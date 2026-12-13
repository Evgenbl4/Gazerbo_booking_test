"use client";

import { useState, useEffect } from "react";
import Link from "next/link";

// Types
type Platform = "telegram" | "max";
type UnitType = "flat" | "apartment";
type BookingStatus = "active" | "cancelled" | "pending";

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

export default function HomePage() {
  const todayKey = dateKey(new Date());
  const lastDate = addDays(todayKey, 14);

  const [platform, setPlatform] = useState<Platform | null>(null);
  const [initData, setInitData] = useState("");
  const [platformReady, setPlatformReady] = useState(false);
  const [platformChecking, setPlatformChecking] = useState(true);

  const [membership, setMembership] = useState<Membership | null>(null);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [membershipError, setMembershipError] = useState(false);

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [selectedGazebo, setSelectedGazebo] = useState<number | null>(null);

  const [bookingDate, setBookingDate] = useState(todayKey);
  const [bookingStartHour, setBookingStartHour] = useState(10);
  const [bookingDuration, setBookingDuration] = useState(2);
  const [bookingGazebo, setBookingGazebo] = useState<number | null>(null);
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  // Определение платформы и авторизация.
  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function connectApp() {
      const telegram = window.Telegram?.WebApp;
      const max = window.WebApp;

      let detectedPlatform: Platform | null = null;
      let data = "";

      if (telegram?.initData) {
        detectedPlatform = "telegram";
        data = telegram.initData;
      } else if (max?.initData) {
        detectedPlatform = "max";
        data = max.initData;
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

      if (detectedPlatform === "telegram") {
        telegram?.ready();
        telegram?.expand();
      } else {
        max?.ready?.();
        max?.expand?.();
      }

      try {
        const authUrl =
          detectedPlatform === "telegram"
            ? "/api/telegram"
            : "/api/max/auth";

        const response = await fetch(authUrl, {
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

  // Проверка привязки помещения.
  async function loadMembership(data = initData) {
    if (!data || !platform) return;

    setMembershipLoading(true);
    setMembershipError(false);

    try {
      const response = await fetch(
        `/api/unit?initData=${encodeURIComponent(data)}`,
        {
          cache: "no-store",
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось проверить привязку"
        );
      }

      const membershipData = result.membership ?? null;

      if (membershipData) {
        setMembership({
          id: Number(membershipData.id),
          status: membershipData.status,
          unitId:
            membershipData.unitId !== undefined
              ? Number(membershipData.unitId)
              : membershipData.unit_id !== undefined
                ? Number(membershipData.unit_id)
                : undefined,
          unitType: membershipData.unitType ?? membershipData.unit_type,
          unitNumber: Number(membershipData.unitNumber ?? membershipData.unit_number),
          unitLetter: membershipData.unitLetter ?? membershipData.unit_letter ?? "",
        });
      } else {
        setMembership(null);
      }
    } catch (error) {
      console.error("Ошибка проверки привязки:", error);
      setMembershipError(true);
    } finally {
      setMembershipLoading(false);
    }
  }

  // Первоначальная загрузка данных.
  useEffect(() => {
    let cancelled = false;

    async function loadInitialData() {
      if (platformReady && initData && platform) {
        setLoading(true);
        setError("");

        try {
          await Promise.all([
            loadMembership(initData),
            new Promise((resolve) => setTimeout(resolve, 1000)),
          ]);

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
          }
        } catch (error) {
          console.error("Ошибка загрузки данных:", error);

          if (!cancelled) {
            setError(
              error instanceof Error
                ? error.message
                : "Не удалось загрузить данные."
            );
          }
        } finally {
          if (!cancelled) {
            setLoading(false);
          }
        }
      }
    }

    loadInitialData();

    return () => {
      cancelled = true;
    };
  }, [platformReady, initData, platform, todayKey, lastDate]);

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
    setError("");
  };

  // Создание бронирования.
  async function createBooking() {
    if (
      !initData ||
      !bookingGazebo ||
      bookingStartHour >= bookingStartHour + bookingDuration
    ) {
      setMessage("Выберите корректные данные для бронирования.");
      return;
    }

    if (!membership || membership.status !== "active") {
      setMessage("Сначала привяжите помещение в профиле.");
      return;
    }

    setBookingSubmitting(true);
    setMessage("");

    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          bookingDate,
          startHour: bookingStartHour,
          duration: bookingDuration,
          gazeboNumber: bookingGazebo,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось создать бронирование."
        );
      }

      setMessage("Бронирование успешно создано.");

      // Обновляем календарь
      await refreshBookings();
      setBookingSubmitting(false);
    } catch (error) {
      console.error("Ошибка создания бронирования:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось создать бронирование."
      );

      await refreshBookings();
      setBookingSubmitting(false);
    }
  }

  // Получение информации о занятости конкретной беседки.
  function getGazeboAvailability(gazeboNumber: number, dateKey: string) {
    const bookingsForDate = bookings.filter(
      (booking) => booking.booking_date === dateKey
    );

    if (!bookingsForDate.length) {
      return "free";
    }

    for (const booking of bookingsForDate) {
      if (booking.gazebo_number === gazeboNumber) {
        const start = hourFromTime(booking.start_time);
        const end = hourFromTime(booking.end_time);

        if (start <= bookingStartHour && end >= bookingStartHour + bookingDuration) {
          return "occupied";
        }
      }
    }

    return "free";
  }

  const dates = Array.from({ length: 15 }, (_, index) =>
    addDays(todayKey, index)
  );

  return (
    <main className="min-h-screen bg-slate-100 px-3 py-6">
      <div className="mx-auto max-w-md overflow-hidden rounded-3xl bg-white shadow-lg">
        <header className="bg-green-800 px-5 py-7 text-center text-white">
          <div className="text-4xl">🏕</div>

          <h1 className="mt-2 text-2xl font-bold">
            Бронирование беседки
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

          {/* Основная часть страницы */}
          {platformReady && (
            <>
              <Link
                href="/profile"
                className="mb-3 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
              >
                Профиль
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

              {/* Информация о привязке */}
              {membershipLoading && (
                <div className="mb-5 rounded-xl bg-blue-100 p-4 text-sm font-medium text-blue-900">
                  Проверяем привязку помещения...
                </div>
              )}

              {!membershipLoading && membershipError && !membership && (
                <div className="mb-5 rounded-2xl border border-red-300 bg-red-50 p-4">
                  <h2 className="font-bold text-red-900">
                    Не удалось проверить привязку
                  </h2>

                  <p className="mt-2 text-sm text-red-900">
                    Возникла техническая ошибка при проверке. Попробуйте
                    ещё раз.
                  </p>

                  <button
                    type="button"
                    onClick={() => loadMembership()}
                    className="mt-4 w-full rounded-xl bg-red-700 py-3 font-bold text-white"
                  >
                    Проверить снова
                  </button>
                </div>
              )}

              {!membershipLoading && membership?.status === "active" && (
                <div className="mb-5 rounded-2xl border border-green-300 bg-green-50 p-4">
                  <p className="font-bold text-green-900">
                    Вы привязаны к {membership.unitType === "flat" ? "квартире" : "апартаментам"} №{membership.unitNumber}{membership.unitLetter || ""}
                  </p>
                </div>
              )}

              {!membershipLoading && !membershipError && !membership && (
                <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-4">
                  <p className="font-bold text-amber-950">
                    Привяжите помещение в профиле
                  </p>
                  <p className="mt-1 text-sm text-amber-950">
                    Для бронирования необходимо привязать квартиру или апартамент, где вы проживаете.
                  </p>
                </div>
              )}

              {/* Форма бронирования */}
              {membership?.status === "active" && (
                <section className="mb-5 rounded-2xl border border-green-300 bg-green-50 p-4">
                  <h2 className="text-lg font-bold text-green-950">Бронирование</h2>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm font-bold text-slate-900">
                        Дата бронирования
                      </label>

                      <input
                        type="date"
                        value={bookingDate}
                        onChange={(event) => setBookingDate(event.target.value)}
                        className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900">
                        Номер беседки
                      </label>

                      <select
                        value={bookingGazebo || ""}
                        onChange={(event) => setBookingGazebo(Number(event.target.value))}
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
                        Начало бронирования
                      </label>

                      <select
                        value={bookingStartHour}
                        onChange={(event) => setBookingStartHour(Number(event.target.value))}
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
                        Длительность
                      </label>

                      <select
                        value={bookingDuration}
                        onChange={(event) => setBookingDuration(Number(event.target.value))}
                        className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                      >
                        {NORMAL_DURATIONS.map((duration) => (
                          <option key={duration} value={duration}>
                            {duration} часов
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={createBooking}
                    disabled={bookingSubmitting || !bookingGazebo}
                    className="mt-4 w-full rounded-xl bg-green-800 py-3 font-bold text-white disabled:opacity-50"
                  >
                    {bookingSubmitting ? "Создаем..." : "Забронировать"}
                  </button>

                  {message && (
                    <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-900">
                      {message}
                    </div>
                  )}
                </section>
              )}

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
                    const availability = getGazeboAvailability(gazeboNumber, selectedDate);
                    const isSelected = selectedGazebo === gazeboNumber;
                    const disabled = availability === "occupied";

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
                              ? "bg-red-200 text-red-900"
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
                        .map((booking) => (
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

                              <span className={`rounded-full px-3 py-1 text-xs font-bold ${
                                booking.status === "active"
                                  ? "bg-green-100 text-green-800"
                                  : booking.status === "cancelled"
                                    ? "bg-red-100 text-red-800"
                                    : "bg-amber-100 text-amber-800"
                              }`}>
                                {booking.status === "active"
                                  ? "Активно"
                                  : booking.status === "cancelled"
                                    ? "Отменено"
                                    : "Ожидает"}
                              </span>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </section>
              )}

              <Link
                href="/admin"
                className="mt-5 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
              >
                Панель администратора
              </Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}