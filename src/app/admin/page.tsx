"use client";

import { useState, useEffect } from "react";
import Link from "next/link";

// Types
type Platform = "telegram" | "max";
type BookingStatus = "active" | "cancelled" | "pending";
type UnitType = "flat" | "apartment";

interface Booking {
  id: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  gazebo_number: number;
  unit_type: UnitType;
  unit_number: number;
  unit_letter: string;
  status: BookingStatus;
}

interface GazeboBlock {
  id: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  gazebo_number: number;
}

interface Membership {
  id: number;
  status: "active" | "pending" | "rejected";
  unitId?: number;
  unitType: UnitType;
  unitNumber: number;
  unitLetter: string;
}

// Constants
const days = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const BOOKING_START_HOURS = [8, 10, 12, 14, 16, 18, 20];
const NORMAL_DURATIONS = [2, 4, 6];

function dateKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function dateFromKey(key: string) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function addDays(dateKey: string, days: number) {
  const date = dateFromKey(dateKey);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

function hourFromTime(time: string) {
  return Number(time.split(':')[0]);
}

function formatBookingDate(dateKey: string) {
  const date = dateFromKey(dateKey);
  return `${date.getUTCDate()} ${['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'][date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export default function AdminPage() {
  const todayKey = dateKey(new Date());
  const lastDate = addDays(todayKey, 14);

  const [platform, setPlatform] = useState<Platform | null>(null);
  const [initData, setInitData] = useState("");
  const [platformReady, setPlatformReady] = useState(false);
  const [platformChecking, setPlatformChecking] = useState(true);

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [blocks, setBlocks] = useState<GazeboBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [selectedGazebo, setSelectedGazebo] = useState<number | null>(null);

  const [bookingToCancel, setBookingToCancel] = useState<Booking | null>(null);
  const [cancellingBookingId, setCancellingBookingId] = useState<number | null>(
    null
  );

  const [blockDate, setBlockDate] = useState(todayKey);
  const [blockStartHour, setBlockStartHour] = useState(10);
  const [blockEndHour, setBlockEndHour] = useState(14);
  const [blockingGazebo, setBlockingGazebo] = useState<number | null>(null);
  const [blocking, setBlocking] = useState(false);

  // Определение платформы и авторизация.
  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function connectApp() {
      const telegram = window.Telegram?.WebApp;

      let detectedPlatform: Platform | null = null;
      let data = "";

      if (telegram?.initData) {
        detectedPlatform = "telegram";
        data = telegram.initData;
      }

      if (!detectedPlatform || !data) {
        attempts++;

        if (attempts < 50 && !cancelled) {
          timer = setTimeout(connectApp, 200);
        } else if (!cancelled) {
          setPlatformChecking(false);
        }

        return;
      }

      if (cancelled) return;

      setPlatform(detectedPlatform);
      setInitData(data);

      telegram?.ready();
      telegram?.expand();

      try {
        const response = await fetch("/api/telegram", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ initData: data }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error ||
              `Ошибка авторизации ${detectedPlatform.toUpperCase()}`
          );
        }

        if (!cancelled) {
          setPlatformReady(true);
        }
      } catch (error) {
        console.error("Ошибка авторизации:", error);

        if (!cancelled) {
          setPlatformReady(false);
        }
      } finally {
        if (!cancelled) {
          setPlatformChecking(false);
        }
      }
    }

    connectApp();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Первоначальная загрузка календаря.
  useEffect(() => {
    let cancelled = false;

    async function loadBookings() {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          `/api/bookings?from=${todayKey}&to=${lastDate}&_=${Date.now()}`,
          {
            cache: "no-store",
            headers: {
              "Cache-Control": "no-cache",
              Pragma: "no-cache",
            },
          }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Не удалось загрузить бронирования"
          );
        }

        if (!cancelled) {
          setBookings(result.bookings ?? []);
          setBlocks(result.blocks ?? []);
        }
      } catch (error) {
        console.error("Ошибка загрузки календаря:", error);

        if (!cancelled) {
          setError(
            error instanceof Error
              ? error.message
              : "Не удалось загрузить занятость."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadBookings();

    return () => {
      cancelled = true;
    };
  }, [todayKey, lastDate]);

  // Автоматическое обновление календаря каждые 10 секунд.
  useEffect(() => {
    const update = async () => {
      if (document.visibilityState !== "visible") {
        return;
      }

      try {
        await refreshBookings();
      } catch (error) {
        console.error("Ошибка автоматического обновления календаря:", error);
      }
    };

    const interval = setInterval(update, 10_000);

    const handleFocus = () => {
      update();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        update();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [refreshBookings]);

  // Обновление календаря без использования кэша.
  const refreshBookings = async () => {
    const response = await fetch(
      `/api/bookings?from=${todayKey}&to=${lastDate}&_=${Date.now()}`,
      {
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache",
          Pragma: "no-cache",
        },
      }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.error || "Не удалось загрузить бронирования");
    }

    setBookings(result.bookings ?? []);
    setBlocks(result.blocks ?? []);
    setError("");
  };

  // Получение информации о блокировке конкретной беседки.
  function getGazeboBlock(gazeboNumber: number, dateKey: string) {
    return blocks.find((block) => {
      if (
        block.booking_date !== dateKey ||
        block.gazebo_number !== gazeboNumber
      ) {
        return false;
      }

      const start = hourFromTime(block.start_time);
      const end = hourFromTime(block.end_time);

      return start < 23 && end > 8;
    });
  }

  // Открыть подтверждение отмены.
  function openCancelConfirmation(booking: Booking) {
    setBookingToCancel(booking);
    setSelectedGazebo(null);
    setMessage("");
  }

  // Мгновенно удаляем отменённую бронь из интерфейса.
  function removeBookingFromInterface(bookingId: number) {
    setBookings((previous) =>
      previous.filter((booking) => booking.id !== bookingId)
    );

    setBookingToCancel(null);
  }

  // Выполнение отмены после подтверждения пользователем.
  async function cancelBooking(booking: Booking) {
    if (cancellingBookingId !== null) {
      return;
    }

    const currentBooking = bookings.find(
      (item) => item.id === booking.id
    );

    if (!currentBooking || currentBooking.status === "cancelled") {
      setMessage("Эта бронь уже отменена.");
      return;
    }

    setCancellingBookingId(booking.id);
    setMessage("");

    try {
      const response = await fetch("/api/bookings/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          bookingId: booking.id,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось отменить бронирование."
        );
      }

      removeBookingFromInterface(booking.id);

      setMessage("Бронирование успешно отменено.");

      await Promise.allSettled([
        refreshBookings(),
      ]);
    } catch (error) {
      console.error("Ошибка отмены бронирования:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось отменить бронирование."
      );

      await Promise.allSettled([
        refreshBookings(),
      ]);
    } finally {
      setCancellingBookingId(null);
    }
  }

  // Блок подтверждения отмены.
  function renderCancelConfirmation(booking: Booking) {
    const isCancelling = cancellingBookingId === booking.id;

    return (
      <div className="mt-3 w-full rounded-xl border-2 border-red-300 bg-red-50 p-4">
        <p className="text-base font-bold text-red-900">
          Вы действительно хотите отменить эту бронь?
        </p>

        <div className="mt-2 rounded-lg bg-white p-3">
          <p className="font-bold text-slate-900">
            {formatBookingDate(booking.booking_date)}
          </p>

          <p className="mt-1 text-sm font-semibold text-slate-800">
            {booking.start_time.slice(0, 5)}–
            {booking.end_time.slice(0, 5)}
          </p>

          <p className="mt-1 text-sm font-semibold text-green-800">
            Беседка №{booking.gazebo_number}
          </p>
        </div>

        <div className="mt-3 flex w-full flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={cancellingBookingId !== null}
            onClick={() => setBookingToCancel(null)}
            className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-800 disabled:opacity-50"
          >
            Нет, оставить бронь
          </button>

          <button
            type="button"
            disabled={cancellingBookingId !== null}
            onClick={() => cancelBooking(booking)}
            className="min-h-12 w-full rounded-lg bg-red-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {isCancelling ? "Отменяем..." : "Да, отменить бронь"}
          </button>
        </div>
      </div>
    );
  }

  // Создание блокировки.
  async function createBlock() {
    if (
      !initData ||
      !blockingGazebo ||
      blockStartHour >= blockEndHour
    ) {
      setMessage("Выберите корректные данные для блокировки.");
      return;
    }

    setBlocking(true);
    setMessage("");

    try {
      const response = await fetch("/api/bookings/block", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          date: blockDate,
          startHour: blockStartHour,
          endHour: blockEndHour,
          gazeboNumber: blockingGazebo,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось создать блокировку."
        );
      }

      setMessage("Блокировка успешно создана.");

      // Обновляем календарь
      await refreshBookings();
      setBlocking(false);
    } catch (error) {
      console.error("Ошибка создания блокировки:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось создать блокировку."
      );

      await refreshBookings();
      setBlocking(false);
    }
  }

  // Удаление блокировки.
  async function deleteBlock(blockId: number) {
    if (!initData) return;

    try {
      const response = await fetch("/api/bookings/block", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          blockId,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось удалить блокировку."
        );
      }

      setMessage("Блокировка успешно удалена.");

      // Обновляем календарь
      await refreshBookings();
    } catch (error) {
      console.error("Ошибка удаления блокировки:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось удалить блокировку."
      );

      await refreshBookings();
    }
  }

  const dates = Array.from({ length: 15 }, (_, index) =>
    addDays(todayKey, index)
  );

  return (
    <main className="min-h-screen bg-slate-100 px-3 py-6">
      <div className="mx-auto max-w-md overflow-hidden rounded-3xl bg-white shadow-lg">
        <header className="bg-green-800 px-5 py-7 text-center text-white">
          <div className="text-4xl">🛠</div>

          <h1 className="mt-2 text-2xl font-bold">
            Панель администратора
          </h1>
        </header>

        <div className="p-4">
          {/* Подключение платформы */}
          {platformChecking && (
            <div className="mb-5 rounded-xl bg-blue-50 p-4 text-sm text-blue-900">
              Подключаем приложение...
            </div>
          )}

          {!platformChecking && !platformReady && (
            <div className="mb-5 rounded-xl bg-amber-100 p-4 text-sm font-medium text-amber-900">
              Не удалось подключиться к приложению. Закройте его и откройте
              снова через бота.
            </div>
          )}

          {/* Основная часть панели администратора */}
          {platformReady && (
            <>
              <Link
                href="/"
                className="mb-3 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
              >
                ← Вернуться к бронированию
              </Link>

              {/* Статус ошибки */}
              {error && (
                <div className="mb-5 rounded-2xl border border-red-300 bg-red-50 p-4">
                  <h2 className="font-bold text-red-900">
                    Ошибка загрузки данных
                  </h2>

                  <p className="mt-2 text-sm text-red-900">
                    {error}
                  </p>

                  <button
                    type="button"
                    onClick={() => refreshBookings()}
                    className="mt-4 w-full rounded-xl bg-red-700 py-3 font-bold text-white"
                  >
                    Повторить загрузку
                  </button>
                </div>
              )}

              {/* Информация о блокировке */}
              <section className="mb-5 rounded-2xl border border-green-300 bg-green-50 p-4">
                <h2 className="text-lg font-bold text-green-950">Блокировка беседок</h2>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-sm font-bold text-slate-900">
                      Дата блокировки
                    </label>

                    <input
                      type="date"
                      value={blockDate}
                      onChange={(event) => setBlockDate(event.target.value)}
                      className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-900">
                      Номер беседки
                    </label>

                    <select
                      value={blockingGazebo || ""}
                      onChange={(event) => setBlockingGazebo(Number(event.target.value))}
                      className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                    >
                      <option value="">Выберите беседку</option>
                      {Array.from({ length: 16 }, (_, i) => i + 1).map(
                        (gazeboNumber) => (
                          <option key={gazeboNumber} value={gazeboNumber}>
                            №{gazeboNumber}
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-900">
                      Начало блокировки
                    </label>

                    <select
                      value={blockStartHour}
                      onChange={(event) => setBlockStartHour(Number(event.target.value))}
                      className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                    >
                      {BOOKING_START_HOURS.map((hour) => (
                        <option key={hour} value={hour}>
                          {String(hour).padStart(2, "0")}:00
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-900">
                      Конец блокировки
                    </label>

                    <select
                      value={blockEndHour}
                      onChange={(event) => setBlockEndHour(Number(event.target.value))}
                      className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                    >
                      {BOOKING_START_HOURS.map((hour) => (
                        <option key={hour} value={hour}>
                          {String(hour).padStart(2, "0")}:00
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={createBlock}
                  disabled={blocking || !blockingGazebo}
                  className="mt-4 w-full rounded-xl bg-green-800 py-3 font-bold text-white disabled:opacity-50"
                >
                  {blocking ? "Создаем..." : "Создать блокировку"}
                </button>

                {message && (
                  <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-900">
                    {message}
                  </div>
                )}
              </section>

              <h2 className="mb-3 text-lg font-bold text-slate-900">
                Календарь бронирований
              </h2>

              <div className="grid grid-cols-7 gap-1">
                {dates.map((key) => {
                  const active = selectedDate === key;
                  const date = dateFromKey(key);

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setSelectedDate(key);
                        setSelectedGazebo(null);
                        setBookingToCancel(null);
                        setMessage("");
                      }}
                      className={`rounded-xl py-3 text-center ${
                        active
                          ? "bg-green-800 text-white"
                          : "bg-slate-100 text-slate-900"
                      }`}
                    >
                      <span className="block text-xs">
                        {days[date.getUTCDay()]}
                      </span>
                      <span className="block font-bold">
                        {date.getUTCDate()}
                      </span>
                    </button>
                  );
                })}
              </div>

              <h2 className="mt-5 mb-3 text-lg font-bold text-slate-900">
                Выберите беседку
              </h2>

              <div className="grid grid-cols-4 gap-2">
                {Array.from({ length: 16 }, (_, i) => i + 1).map(
                  (gazeboNumber) => {
                    const block = getGazeboBlock(gazeboNumber, selectedDate);
                    const isSelected = selectedGazebo === gazeboNumber;
                    const disabled = !block;

                    return (
                      <button
                        key={gazeboNumber}
                        type="button"
                        onClick={() => {
                          if (!disabled) {
                            setSelectedGazebo(gazeboNumber);
                            setMessage("");
                          }
                        }}
                        className={`rounded-xl py-3 text-center ${
                          isSelected
                            ? "bg-green-800 text-white"
                            : disabled
                              ? "bg-slate-200 text-slate-400"
                              : "bg-slate-100 text-slate-900"
                        }`}
                        disabled={disabled}
                      >
                        <span className="block font-bold">
                          №{gazeboNumber}
                        </span>
                      </button>
                    );
                  }
                )}
              </div>

              {/* Список бронирований на выбранную дату и беседку */}
              {selectedGazebo !== null && (
                <section className="mt-5 rounded-2xl border border-green-300 bg-green-50 p-4">
                  <h2 className="text-lg font-bold text-green-950">
                    Бронирования на {formatBookingDate(selectedDate)} в беседке №{selectedGazebo}
                  </h2>

                  {loading ? (
                    <p className="mt-3 text-sm text-green-900">
                      Загружаем бронирования...
                    </p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {bookings
                        .filter((booking) => {
                          return (
                            booking.booking_date === selectedDate &&
                            booking.gazebo_number === selectedGazebo
                          );
                        })
                        .sort((a, b) => a.start_time.localeCompare(b.start_time))
                        .map((booking) => {
                          const isAwaitingCancel =
                            bookingToCancel?.id === booking.id;

                          const isCancelling =
                            cancellingBookingId === booking.id;

                          return (
                            <div
                              key={booking.id}
                              className="rounded-xl border border-green-200 bg-white p-3"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-900">
                                    {booking.start_time.slice(0, 5)}–
                                    {booking.end_time.slice(0, 5)}
                                  </p>

                                  <p className="mt-1 text-sm text-green-800">
                                    {booking.unit_type === "flat"
                                      ? `Кв. ${booking.unit_number}`
                                      : `Ап. ${booking.unit_number}${booking.unit_letter || ""}`}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  disabled={cancellingBookingId !== null}
                                  onClick={() => {
                                    if (isAwaitingCancel) {
                                      setBookingToCancel(null);
                                    } else {
                                      openCancelConfirmation(booking);
                                    }
                                  }}
                                  className="shrink-0 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-800 disabled:opacity-50"
                                >
                                  {isCancelling
                                    ? "Отменяем..."
                                    : isAwaitingCancel
                                      ? "Закрыть"
                                      : "Отменить"}
                                </button>
                              </div>

                              {isAwaitingCancel &&
                                renderCancelConfirmation(booking)}
                            </div>
                          );
                        })}
                    </div>
                  )}

                  {/* Информация о блокировке */}
                  {selectedGazebo !== null && (
                    <div className="mt-4 rounded-xl bg-amber-50 p-3">
                      <h3 className="text-sm font-bold text-amber-950">
                        Состояние беседки:
                      </h3>

                      {block ? (
                        <>
                          <p className="mt-1 text-sm text-amber-950">
                            Заблокировано с {block.start_time.slice(0, 5)} до {block.end_time.slice(0, 5)}
                          </p>
                          <button
                            type="button"
                            onClick={() => deleteBlock(block.id)}
                            className="mt-2 rounded-lg bg-red-700 px-3 py-1 text-xs font-bold text-white"
                          >
                            Удалить блокировку
                          </button>
                        </>
                      ) : (
                        <p className="mt-1 text-sm text-amber-950">
                          Беседка свободна
                        </p>
                      )}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}