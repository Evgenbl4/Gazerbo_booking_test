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

interface BlockedGazebo {
  id: number;
  gazebo_number: number;
  start_date: string;
  end_date: string;
  reason: string;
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

export default function AdminPage() {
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

  const [blockedGazebo, setBlockedGazebo] = useState<BlockedGazebo | null>(null);
  const [blockedGazeboLoading, setBlockedGazeboLoading] = useState(false);

  const [newBlockedGazebo, setNewBlockedGazebo] = useState({
    gazeboNumber: 1,
    startDate: todayKey,
    endDate: todayKey,
    reason: "",
  });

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

  // Создание блокировки беседки.
  async function createBlockedGazebo() {
    if (!initData) {
      setMessage("Ошибка авторизации.");
      return;
    }

    if (!newBlockedGazebo.reason.trim()) {
      setMessage("Укажите причину блокировки.");
      return;
    }

    try {
      const response = await fetch("/api/blocked", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          gazeboNumber: newBlockedGazebo.gazeboNumber,
          startDate: newBlockedGazebo.startDate,
          endDate: newBlockedGazebo.endDate,
          reason: newBlockedGazebo.reason,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось создать блокировку."
        );
      }

      setMessage("Блокировка успешно создана.");
      setNewBlockedGazebo({
        gazeboNumber: 1,
        startDate: todayKey,
        endDate: todayKey,
        reason: "",
      });

      // Обновляем данные
      await refreshBookings();
    } catch (error) {
      console.error("Ошибка создания блокировки:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось создать блокировку."
      );
    }
  }

  // Удаление блокировки беседки.
  async function deleteBlockedGazebo(blockedId: number) {
    if (!initData) {
      setMessage("Ошибка авторизации.");
      return;
    }

    try {
      const response = await fetch("/api/blocked", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          blockedId,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось удалить блокировку."
        );
      }

      setMessage("Блокировка успешно удалена.");

      // Обновляем данные
      await refreshBookings();
    } catch (error) {
      console.error("Ошибка удаления блокировки:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось удалить блокировку."
      );
    }
  }

  const dates = Array.from({ length: 15 }, (_, index) =>
    addDays(todayKey, index)
  );

  return (
    <main className="min-h-screen bg-slate-100 px-3 py-6">
      <div className="mx-auto max-w-md overflow-hidden rounded-3xl bg-white shadow-lg">
        <header className="bg-green-800 px-5 py-7 text-center text-white">
          <div className="text-4xl">🔧</div>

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

          {/* Основная часть страницы */}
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

              {!membershipLoading && membership?.status !== "active" && (
                <div className="mb-5 rounded-2xl border border-red-300 bg-red-50 p-4">
                  <h2 className="font-bold text-red-900">
                    Доступ ограничен
                  </h2>

                  <p className="mt-2 text-sm text-red-900">
                    Для доступа к панели администратора необходимо привязать помещение.
                  </p>
                </div>
              )}

              {membership?.status === "active" && (
                <div className="mb-5 rounded-2xl border border-green-300 bg-green-50 p-4">
                  <p className="font-bold text-green-900">
                    Вы привязаны к {membership.unitType === "flat" ? "квартире" : "апартаментам"} №{membership.unitNumber}{membership.unitLetter || ""}
                  </p>
                </div>
              )}

              {/* Форма создания блокировки */}
              {membership?.status === "active" && (
                <section className="mb-5 rounded-2xl border border-green-300 bg-green-50 p-4">
                  <h2 className="text-lg font-bold text-green-950">Создать блокировку</h2>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm font-bold text-slate-900">
                        Номер беседки
                      </label>

                      <select
                        value={newBlockedGazebo.gazeboNumber}
                        onChange={(event) => setNewBlockedGazebo({
                          ...newBlockedGazebo,
                          gazeboNumber: Number(event.target.value)
                        })}
                        className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                      >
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

                      <input
                        type="date"
                        value={newBlockedGazebo.startDate}
                        onChange={(event) => setNewBlockedGazebo({
                          ...newBlockedGazebo,
                          startDate: event.target.value
                        })}
                        className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900">
                        Конец блокировки
                      </label>

                      <input
                        type="date"
                        value={newBlockedGazebo.endDate}
                        onChange={(event) => setNewBlockedGazebo({
                          ...newBlockedGazebo,
                          endDate: event.target.value
                        })}
                        className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900">
                        Причина блокировки
                      </label>

                      <input
                        type="text"
                        value={newBlockedGazebo.reason}
                        onChange={(event) => setNewBlockedGazebo({
                          ...newBlockedGazebo,
                          reason: event.target.value
                        })}
                        className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                        placeholder="Причина"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={createBlockedGazebo}
                    className="mt-4 w-full rounded-xl bg-green-800 py-3 font-bold text-white"
                  >
                    Создать блокировку
                  </button>

                  {message && (
                    <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-900">
                      {message}
                    </div>
                  )}
                </section>
              )}

              {/* Список существующих блокировок */}
              <section className="mb-5 rounded-2xl border border-green-300 bg-green-50 p-4">
                <h2 className="text-lg font-bold text-green-950">Активные блокировки</h2>

                {loading ? (
                  <p className="mt-3 text-sm text-green-900">
                    Загружаем блокировки...
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {bookings
                      .filter((booking) => booking.status === "cancelled")
                      .map((booking) => {
                        const start = hourFromTime(booking.start_time);
                        const end = hourFromTime(booking.end_time);
                        
                        return (
                          <div
                            key={booking.id}
                            className="rounded-xl border border-green-200 bg-white p-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900">
                                  Блокировка беседки №{booking.gazebo_number}
                                </p>

                                <p className="mt-1 text-sm text-green-800">
                                  {booking.booking_date} с {start}:00 до {end}:00
                                </p>
                                
                                <p className="mt-1 text-sm text-green-800">
                                  Причина: {booking.unit_letter || "Не указана"}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => deleteBlockedGazebo(booking.id)}
                                className="rounded-full bg-red-700 px-3 py-1 text-xs font-bold text-white"
                              >
                                Удалить
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </section>

              <h2 className="mb-3 text-lg font-bold text-slate-900">
                Календарь бронирований
              </h2>

              <div className="grid grid-cols-7 gap-1">
                {dates.map((key) => {
                  const date = dateFromKey(key);

                  return (
                    <button
                      key={key}
                      type="button"
                      className="rounded-xl py-3 text-center bg-slate-100 text-slate-900"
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
                Бронирования
              </h2>

              {loading ? (
                <p className="text-center py-4 text-green-900">
                  Загружаем бронирования...
                </p>
              ) : (
                <div className="space-y-3">
                  {bookings
                    .sort((a, b) => a.booking_date.localeCompare(b.booking_date))
                    .map((booking) => {
                      const start = hourFromTime(booking.start_time);
                      const end = hourFromTime(booking.end_time);
                      
                      return (
                        <div
                          key={booking.id}
                          className="rounded-xl border border-green-200 bg-white p-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900">
                                {booking.booking_date} с {start}:00 до {end}:00
                              </p>

                              <p className="mt-1 text-sm text-green-800">
                                Беседка №{booking.gazebo_number}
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
                      );
                    })}
                </div>
              )}

              <Link
                href="/profile"
                className="mt-5 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
              >
                Профиль
              </Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}