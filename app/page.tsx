"use client";

import { useEffect, useState } from "react";

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        ready: () => void;
        expand: () => void;
      };
    };
  }
}

const days = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

type Booking = {
  booking_date: string;
  start_time: string;
  end_time: string;
  gazebo_number: number;
};

type UnitRequest = {
  id: number;
  unitId: number;
  unitType: string;
  unitNumber: number;
  firstName: string;
};

type Membership = {
  id: number;
  status: "active" | "pending";
  unitType: "flat" | "apartment";
  unitNumber: number;
};

function dateKey(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

function dateFromKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

function addDays(key: string, amount: number) {
  const date = dateFromKey(key);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function hourFromTime(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours + minutes / 60;
}

function isGazeboFree(
  gazeboNumber: number,
  date: string,
  start: number,
  duration: number,
  bookings: Booking[]
) {
  const end = start + duration;

  return !bookings.some((booking) => {
    if (
      booking.booking_date !== date ||
      booking.gazebo_number !== gazeboNumber
    ) {
      return false;
    }

    const bookingStart = hourFromTime(booking.start_time);
    const bookingEnd = hourFromTime(booking.end_time);

    return start < bookingEnd && end > bookingStart;
  });
}

export default function Home() {
  const todayKey = dateKey(new Date());
  const lastDate = addDays(todayKey, 13);

  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [selectedStart, setSelectedStart] = useState<number | null>(null);
  const [duration, setDuration] = useState(1);

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [initData, setInitData] = useState("");
  const [telegramReady, setTelegramReady] = useState(false);
  const [telegramChecking, setTelegramChecking] = useState(true);

  const [unitType, setUnitType] = useState("flat");
  const [unitNumber, setUnitNumber] = useState("1");
  const [unitLoading, setUnitLoading] = useState(false);
  const [unitMessage, setUnitMessage] = useState("");
  const [unitStatus, setUnitStatus] = useState("");

  const [membership, setMembership] = useState<Membership | null>(null);
  const [membershipLoading, setMembershipLoading] = useState(false);

  const [requests, setRequests] = useState<UnitRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestActionId, setRequestActionId] = useState<number | null>(null);
  const [requestMessage, setRequestMessage] = useState("");

  // Загрузка занятости беседок
  useEffect(() => {
    let cancelled = false;

    async function loadBookings() {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          `/api/bookings?from=${todayKey}&to=${lastDate}`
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

  // Подключение Telegram
  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function registerTelegramUser() {
      const telegram = window.Telegram?.WebApp;
      const data = telegram?.initData;

      if (!telegram || !data) {
        attempts += 1;

        if (attempts < 50 && !cancelled) {
          timer = setTimeout(registerTelegramUser, 200);
        } else if (!cancelled) {
          setTelegramChecking(false);
          console.error(
            "Telegram WebApp не передал initData после ожидания."
          );
        }

        return;
      }

      if (cancelled) return;

      telegram.ready();
      telegram.expand();

      setInitData(data);

      try {
        const response = await fetch("/api/telegram", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            initData: data,
          }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          console.error("Ошибка регистрации Telegram:", result.error);

          if (!cancelled) {
            setTelegramReady(false);
            setTelegramChecking(false);
          }

          return;
        }

        if (!cancelled) {
          setTelegramReady(true);
          setTelegramChecking(false);
          console.log("Пользователь Telegram зарегистрирован");
        }
      } catch (error) {
        console.error("Ошибка связи с сервером:", error);

        if (!cancelled) {
          setTelegramReady(false);
          setTelegramChecking(false);
        }
      }
    }

    registerTelegramUser();

    return () => {
      cancelled = true;

      if (timer) {
        clearTimeout(timer);
      }
    };
  }, []);

  // Загрузка информации о привязке помещения
  async function loadMembership(data = initData) {
    if (!data) return;

    setMembershipLoading(true);

    try {
      const response = await fetch(
        `/api/unit?initData=${encodeURIComponent(data)}`
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось проверить привязку помещения"
        );
      }

      setMembership(result.membership ?? null);
    } catch (error) {
      console.error("Ошибка загрузки привязки:", error);

      setUnitMessage(
        error instanceof Error
          ? error.message
          : "Не удалось проверить привязку помещения"
      );
    } finally {
      setMembershipLoading(false);
    }
  }

  // Загрузка заявок на подтверждение
  async function loadUnitRequests() {
    if (!initData || !telegramReady) return;

    setRequestsLoading(true);

    try {
      const response = await fetch(
        `/api/unit-requests?initData=${encodeURIComponent(initData)}`
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось загрузить заявки"
        );
      }

      setRequests(result.requests ?? []);
    } catch (error) {
      console.error("Ошибка загрузки заявок:", error);

      setRequestMessage(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить заявки"
      );
    } finally {
      setRequestsLoading(false);
    }
  }

  // После подключения Telegram загружаем привязку и заявки
  useEffect(() => {
    if (telegramReady && initData) {
      loadMembership(initData);
      loadUnitRequests();
    }
  }, [telegramReady, initData]);

  // Обработка заявки второго жильца
  async function handleUnitRequest(
    requestId: number,
    action: "approve" | "reject"
  ) {
    if (!initData || !telegramReady) {
      setRequestMessage("Не удалось подключиться к Telegram.");
      return;
    }

    const confirmation =
      action === "approve"
        ? "Подтвердить второго жильца?"
        : "Отклонить заявку второго жильца?";

    if (!window.confirm(confirmation)) {
      return;
    }

    setRequestActionId(requestId);
    setRequestMessage("");

    try {
      const response = await fetch("/api/unit-requests", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          requestId,
          action,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось обработать заявку"
        );
      }

      setRequestMessage(result.message || "Заявка обработана.");

      await loadUnitRequests();
    } catch (error) {
      setRequestMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка при обработке заявки"
      );
    } finally {
      setRequestActionId(null);
    }
  }

  // Привязка помещения
  async function connectUnit() {
    if (!initData || !telegramReady) {
      setUnitMessage(
        "Не удалось подключиться к Telegram. Попробуйте открыть приложение заново."
      );
      return;
    }

    const number = Number(unitNumber);
    const maxNumber = unitType === "flat" ? 136 : 56;

    if (
      !Number.isInteger(number) ||
      number < 1 ||
      number > maxNumber
    ) {
      setUnitMessage(`Введите номер от 1 до ${maxNumber}.`);
      return;
    }

    setUnitLoading(true);
    setUnitMessage("");
    setUnitStatus("");

    try {
      const response = await fetch("/api/unit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          unitType,
          unitNumber: number,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось привязать помещение"
        );
      }

      setUnitStatus(result.status ?? "");
      setUnitMessage(result.message ?? "Заявка обработана.");

      await loadMembership();
      await loadUnitRequests();
    } catch (error) {
      setUnitMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка. Попробуйте ещё раз."
      );
    } finally {
      setUnitLoading(false);
    }
  }

  const dates = Array.from({ length: 14 }, (_, index) =>
    addDays(todayKey, index)
  );

  function isHourAvailable(hour: number) {
    return (
      isGazeboFree(1, selectedDate, hour, 1, bookings) ||
      isGazeboFree(2, selectedDate, hour, 1, bookings)
    );
  }

  function isDurationAvailable(hours: number) {
    if (selectedStart === null) return false;

    return (
      isGazeboFree(1, selectedDate, selectedStart, hours, bookings) ||
      isGazeboFree(2, selectedDate, selectedStart, hours, bookings)
    );
  }

  function confirmBooking() {
    if (selectedStart === null) return;

    setMessage(
      "Время свободно. Создание бронирования подключим следующим этапом."
    );
  }

  const unitName =
    membership?.unitType === "flat" ? "квартире" : "апартаменте";

  return (
    <main className="min-h-screen bg-slate-100 px-3 py-6">
      <div className="mx-auto max-w-md overflow-hidden rounded-3xl bg-white shadow-lg">
        <header className="bg-green-800 px-5 py-7 text-center text-white">
          <div className="text-4xl">🌿</div>

          <h1 className="mt-2 text-2xl font-bold">
            Бронирование беседки
          </h1>

          <p className="mt-2 text-sm text-green-100">
            Выберите день и свободное время
          </p>
        </header>

        <div className="p-4">
          {/* Кнопка перехода в профиль */}
          <a
            href="/profile"
            className="mb-5 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
          >
            👤 Мой профиль
          </a>

          {/* Информация о привязке помещения */}
          {telegramReady && (
            <section className="mb-5">
              {membershipLoading && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                  Проверяем привязку помещения...
                </div>
              )}

              {!membershipLoading &&
                membership?.status === "active" && (
                  <div className="rounded-2xl border border-green-200 bg-green-50 p-4">
                    <div className="text-2xl">🏠</div>

                    <h2 className="mt-2 font-bold text-green-900">
                      Вы закреплены за {unitName} №
                      {membership.unitNumber}
                    </h2>

                    <p className="mt-1 text-sm text-green-800">
                      Ваш аккаунт привязан к помещению.
                      Управлять привязкой можно в профиле.
                    </p>
                  </div>
                )}

              {!membershipLoading &&
                membership?.status === "pending" && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                    <h2 className="font-bold text-amber-900">
                      Заявка ожидает подтверждения
                    </h2>

                    <p className="mt-1 text-sm text-amber-800">
                      Вы подали заявку на привязку к{" "}
                      {membership.unitType === "flat"
                        ? "квартире"
                        : "апартаменту"}{" "}
                      №{membership.unitNumber}.
                    </p>
                  </div>
                )}

              {!membershipLoading && !membership && (
                <section className="rounded-2xl border border-green-200 bg-green-50 p-4">
                  <h2 className="text-lg font-bold text-green-900">
                    Привязка помещения
                  </h2>

                  <p className="mt-1 text-sm text-green-800">
                    Укажите квартиру или апартамент, к которому относится ваш аккаунт.
                  </p>

                  <label className="mt-4 block text-sm font-semibold text-slate-700">
                    Тип помещения
                  </label>

                  <select
                    value={unitType}
                    onChange={(event) => {
                      setUnitType(event.target.value);
                      setUnitNumber("1");
                      setUnitMessage("");
                      setUnitStatus("");
                    }}
                    className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-800"
                  >
                    <option value="flat">Квартира</option>
                    <option value="apartment">Апартамент</option>
                  </select>

                  <label className="mt-4 block text-sm font-semibold text-slate-700">
                    Номер помещения
                  </label>

                  <input
                    type="number"
                    min="1"
                    max={unitType === "flat" ? 136 : 56}
                    value={unitNumber}
                    onChange={(event) => {
                      setUnitNumber(event.target.value);
                      setUnitMessage("");
                      setUnitStatus("");
                    }}
                    className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-800"
                    placeholder="Введите номер"
                  />

                  <button
                    type="button"
                    onClick={connectUnit}
                    disabled={!telegramReady || unitLoading}
                    className="mt-4 w-full rounded-xl bg-green-700 py-3 font-bold text-white disabled:bg-slate-300"
                  >
                    {unitLoading
                      ? "Отправляем..."
                      : "Привязать помещение"}
                  </button>

                  {unitMessage && (
                    <div className="mt-3 rounded-xl bg-white p-3 text-sm text-slate-700">
                      {unitMessage}

                      {unitStatus === "pending" && (
                        <p className="mt-1 font-semibold text-amber-700">
                          Ожидается подтверждение.
                        </p>
                      )}

                      {unitStatus === "active" && (
                        <p className="mt-1 font-semibold text-green-700">
                          Помещение привязано.
                        </p>
                      )}
                    </div>
                  )}
                </section>
              )}
            </section>
          )}

          {telegramChecking && (
            <p className="mb-5 rounded-xl bg-blue-50 p-3 text-sm text-blue-800">
              Подключаемся к Telegram...
            </p>
          )}

          {!telegramReady && !telegramChecking && (
            <p className="mb-5 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
              Не удалось получить данные Telegram. Закройте приложение и откройте его снова через кнопку бота.
            </p>
          )}

          {/* Заявки на привязку */}
          {telegramReady && (
            <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-amber-900">
                  Заявки на привязку
                </h2>

                <button
                  type="button"
                  onClick={loadUnitRequests}
                  disabled={requestsLoading}
                  className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-amber-900 disabled:opacity-50"
                >
                  Обновить
                </button>
              </div>

              <p className="mt-1 text-sm text-amber-800">
                Здесь отображаются заявки вторых жильцов ваших помещений.
              </p>

              {requestsLoading && (
                <p className="mt-3 text-sm text-slate-600">
                  Загружаем заявки...
                </p>
              )}

              {!requestsLoading && requests.length === 0 && (
                <p className="mt-3 rounded-xl bg-white p-3 text-sm text-slate-600">
                  Ожидающих заявок пока нет.
                </p>
              )}

              {requests.map((request) => (
                <div
                  key={request.id}
                  className="mt-3 rounded-xl bg-white p-3"
                >
                  <p className="font-bold text-slate-800">
                    {request.unitType === "flat"
                      ? "Квартира"
                      : "Апартамент"}{" "}
                    №{request.unitNumber}
                  </p>

                  <p className="mt-1 text-sm text-slate-600">
                    Заявитель: {request.firstName}
                  </p>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleUnitRequest(request.id, "approve")
                      }
                      disabled={requestActionId !== null}
                      className="rounded-xl bg-green-700 py-3 text-sm font-bold text-white disabled:opacity-50"
                    >
                      {requestActionId === request.id
                        ? "Обработка..."
                        : "Подтвердить"}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleUnitRequest(request.id, "reject")
                      }
                      disabled={requestActionId !== null}
                      className="rounded-xl bg-red-600 py-3 text-sm font-bold text-white disabled:opacity-50"
                    >
                      Отклонить
                    </button>
                  </div>
                </div>
              ))}

              {requestMessage && (
                <p className="mt-3 rounded-xl bg-white p-3 text-sm text-slate-700">
                  {requestMessage}
                </p>
              )}
            </section>
          )}

          <div className="my-6 border-t border-slate-200" />

          <h2 className="mb-3 text-lg font-bold text-slate-800">
            Выберите дату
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
                    setSelectedStart(null);
                    setMessage("");
                  }}
                  className={`rounded-xl py-3 text-center ${
                    active
                      ? "bg-green-700 text-white"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  <span className="block text-xs">
                    {days[date.getUTCDay()]}
                  </span>

                  <span className="mt-1 block text-lg font-bold">
                    {date.getUTCDate()}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-7">
            <h2 className="text-lg font-bold text-slate-800">
              Свободное время
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              Выберите время начала бронирования
            </p>

            {loading && (
              <p className="mt-3 text-sm text-slate-500">
                Загружаем занятость беседок...
              </p>
            )}

            {error && (
              <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}

            {!loading && !error && (
              <div className="mt-4 grid grid-cols-3 gap-2">
                {Array.from(
                  { length: 13 },
                  (_, index) => index + 10
                ).map((hour) => {
                  const active = selectedStart === hour;
                  const available = isHourAvailable(hour);

                  return (
                    <button
                      key={hour}
                      type="button"
                      disabled={!available}
                      onClick={() => {
                        setSelectedStart(hour);
                        setDuration(1);
                        setMessage("");
                      }}
                      className={`rounded-xl border py-3 font-semibold ${
                        !available
                          ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                          : active
                            ? "border-green-700 bg-green-700 text-white"
                            : "border-green-200 bg-green-50 text-green-800"
                      }`}
                    >
                      {String(hour).padStart(2, "0")}:00

                      {!available && (
                        <span className="block text-xs font-normal">
                          Занято
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            <p className="mt-3 text-xs text-slate-500">
              Серые часы заняты обеими беседками.
            </p>
          </div>

          {selectedStart !== null && !loading && !error && (
            <section className="mt-7 rounded-2xl bg-slate-50 p-4">
              <h2 className="text-lg font-bold text-slate-800">
                Продолжительность
              </h2>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {Array.from(
                  { length: Math.min(6, 23 - selectedStart) },
                  (_, index) => index + 1
                ).map((hours) => {
                  const available = isDurationAvailable(hours);

                  return (
                    <button
                      key={hours}
                      type="button"
                      disabled={!available}
                      onClick={() => {
                        setDuration(hours);
                        setMessage("");
                      }}
                      className={`rounded-xl border py-3 font-semibold ${
                        !available
                          ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                          : duration === hours
                            ? "border-green-700 bg-green-700 text-white"
                            : "border-slate-300 bg-white text-slate-700"
                      }`}
                    >
                      {hours} ч.
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 rounded-xl bg-white p-3 text-center">
                <p className="text-sm text-slate-500">
                  Ваше время
                </p>

                <p className="mt-1 text-xl font-bold text-green-800">
                  {selectedStart}:00 — {selectedStart + duration}:00
                </p>
              </div>

              <button
                type="button"
                onClick={confirmBooking}
                disabled={!isDurationAvailable(duration)}
                className="mt-4 w-full rounded-xl bg-green-700 py-4 font-bold text-white disabled:bg-slate-300"
              >
                Продолжить
              </button>
            </section>
          )}

          {message && (
            <div className="mt-4 rounded-xl bg-blue-50 p-4 text-sm text-blue-800">
              {message}
            </div>
          )}

          <div className="mt-6 rounded-xl bg-green-50 p-4 text-center">
            <p className="font-semibold text-green-800">
              Бесплатное бронирование
            </p>

            <p className="mt-1 text-sm text-green-700">
              Ежедневно с 10:00 до 23:00
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}