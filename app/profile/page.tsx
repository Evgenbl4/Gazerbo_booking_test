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

type Membership = {
  id: number;
  status: "active" | "pending";
  unitType: "flat" | "apartment";
  unitNumber: number;
};

type UnitRequest = {
  id: number;
  unitType: "flat" | "apartment";
  unitNumber: number;
  requesterName?: string | null;
  firstName?: string | null;
  username?: string | null;
};

export default function ProfilePage() {
  const [initData, setInitData] = useState("");
  const [telegramReady, setTelegramReady] = useState(false);
  const [checking, setChecking] = useState(true);

  const [membership, setMembership] = useState<Membership | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const [unitType, setUnitType] = useState<"flat" | "apartment">("flat");
  const [unitNumber, setUnitNumber] = useState("1");

  const [requests, setRequests] = useState<UnitRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestActionId, setRequestActionId] = useState<number | null>(null);
  const [requestMessage, setRequestMessage] = useState("");

  // Подключение Telegram
  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout>;

    async function connectTelegram() {
      const telegram = window.Telegram?.WebApp;
      const data = telegram?.initData;

      if (!telegram || !data) {
        attempts++;

        if (attempts < 50 && !cancelled) {
          timer = setTimeout(connectTelegram, 200);
        } else if (!cancelled) {
          setChecking(false);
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
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ initData: data }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Ошибка подключения Telegram"
          );
        }

        if (!cancelled) {
          setTelegramReady(true);
        }
      } catch (error) {
        console.error(error);

        if (!cancelled) {
          setMessage("Не удалось подключиться к Telegram.");
        }
      } finally {
        if (!cancelled) {
          setChecking(false);
        }
      }
    }

    connectTelegram();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // Загрузка информации о помещении
  async function loadMembership(data = initData) {
    if (!data) return;

    setLoading(true);
    setMessage("");

    try {
      const response = await fetch(
        `/api/unit?initData=${encodeURIComponent(data)}`
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось проверить помещение"
        );
      }

      setMembership(result.membership ?? null);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить информацию о помещении"
      );
    } finally {
      setLoading(false);
    }
  }

  // Загрузка ожидающих заявок
  async function loadUnitRequests(data = initData) {
    if (!data) return;

    setRequestsLoading(true);

    try {
      const response = await fetch(
        `/api/unit-requests?initData=${encodeURIComponent(data)}`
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

  // После подключения Telegram загружаем помещение и заявки
  useEffect(() => {
    if (telegramReady && initData) {
      loadMembership(initData);
      loadUnitRequests(initData);
    }
  }, [telegramReady, initData]);

  // Привязка помещения
  async function connectUnit() {
    if (!initData) return;

    const number = Number(unitNumber);
    const maxNumber = unitType === "flat" ? 136 : 56;

    if (!Number.isInteger(number) || number < 1 || number > maxNumber) {
      setMessage(`Введите номер от 1 до ${maxNumber}.`);
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const response = await fetch("/api/unit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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

      setMessage(result.message || "Заявка обработана.");

      await loadMembership();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка"
      );
    } finally {
      setLoading(false);
    }
  }

  // Отвязка помещения
  async function disconnectUnit() {
    if (!initData) return;

    const confirmed = window.confirm(
      "Вы действительно хотите отвязать свой аккаунт от помещения?"
    );

    if (!confirmed) return;

    setLoading(true);
    setMessage("");

    try {
      const response = await fetch("/api/unit", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initData }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось отвязать помещение"
        );
      }

      setMembership(null);
      setMessage(result.message || "Аккаунт отвязан от помещения.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка при отвязке"
      );
    } finally {
      setLoading(false);
    }
  }

  // Подтверждение или отклонение заявки
  async function handleUnitRequest(
    requestId: number,
    action: "approve" | "reject"
  ) {
    if (!initData) return;

    const confirmed = window.confirm(
      action === "approve"
        ? "Подтвердить привязку этого пользователя к вашему помещению?"
        : "Отклонить заявку этого пользователя?"
    );

    if (!confirmed) return;

    setRequestActionId(requestId);
    setRequestMessage("");

    try {
      const response = await fetch("/api/unit-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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

      setRequestMessage(
        result.message ||
          (action === "approve"
            ? "Заявка подтверждена."
            : "Заявка отклонена.")
      );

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

  const unitName =
    membership?.unitType === "flat" ? "квартире" : "апартаменте";

  return (
    <main className="min-h-screen bg-slate-100 px-3 py-8">
      <div className="mx-auto max-w-md rounded-3xl bg-white p-5 shadow-lg">
        <h1 className="text-2xl font-bold text-slate-800">
          Мой профиль
        </h1>

        <p className="mt-2 text-sm text-slate-500">
          Управление привязкой помещения
        </p>

        {checking && (
          <p className="mt-5 rounded-xl bg-blue-50 p-4 text-sm text-blue-800">
            Подключаемся к Telegram...
          </p>
        )}

        {!checking && !telegramReady && (
          <p className="mt-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
            Откройте эту страницу через Telegram-бота.
          </p>
        )}

        {telegramReady && loading && (
          <p className="mt-5 text-sm text-slate-500">
            Загружаем информацию...
          </p>
        )}

        {telegramReady && !loading && membership?.status === "active" && (
          <section className="mt-5 rounded-2xl border border-green-200 bg-green-50 p-4">
            <div className="text-3xl">🏠</div>

            <h2 className="mt-3 text-lg font-bold text-green-900">
              Вы закреплены за {unitName} №{membership.unitNumber}
            </h2>

            <p className="mt-2 text-sm text-green-800">
              Ваш Telegram-аккаунт успешно привязан к помещению.
            </p>

            <button
              type="button"
              onClick={disconnectUnit}
              disabled={loading}
              className="mt-5 w-full rounded-xl bg-red-600 py-3 font-bold text-white disabled:opacity-50"
            >
              Отвязаться от помещения
            </button>
          </section>
        )}

        {telegramReady && !loading && membership?.status === "pending" && (
          <section className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="font-bold text-amber-900">
              Заявка ожидает подтверждения
            </h2>

            <p className="mt-2 text-sm text-amber-800">
              Вы подали заявку на привязку к{" "}
              {membership.unitType === "flat"
                ? "квартире"
                : "апартаменту"}{" "}
              №{membership.unitNumber}.
            </p>

            <p className="mt-2 text-sm text-amber-800">
              Первый жилец должен подтвердить вашу заявку.
            </p>
          </section>
        )}

        {telegramReady && !loading && !membership && (
          <section className="mt-5 rounded-2xl border border-green-200 bg-green-50 p-4">
            <h2 className="text-lg font-bold text-green-900">
              Привязка помещения
            </h2>

            <label className="mt-4 block text-sm font-semibold text-slate-700">
              Тип помещения
            </label>

            <select
              value={unitType}
              onChange={(event) =>
                setUnitType(event.target.value as "flat" | "apartment")
              }
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3"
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
              onChange={(event) => setUnitNumber(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3"
            />

            <button
              type="button"
              onClick={connectUnit}
              disabled={loading}
              className="mt-4 w-full rounded-xl bg-green-700 py-3 font-bold text-white disabled:opacity-50"
            >
              Привязать помещение
            </button>
          </section>
        )}

        {message && (
          <p className="mt-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-800">
            {message}
          </p>
        )}

        {/* Блок заявок показывается только при наличии заявок */}
        {telegramReady &&
          !requestsLoading &&
          requests.length > 0 && (
            <section className="mt-6 rounded-2xl border border-blue-200 bg-blue-50 p-4">
              <h2 className="text-lg font-bold text-blue-900">
                Заявки на привязку
              </h2>

              <p className="mt-1 text-sm text-blue-800">
                Жильцы хотят привязать свои аккаунты к вашему помещению.
              </p>

              <div className="mt-4 space-y-3">
                {requests.map((request) => {
                  const name =
                    request.requesterName ||
                    request.firstName ||
                    (request.username
                      ? `@${request.username}`
                      : "Жилец");

                  const requestUnitName =
                    request.unitType === "flat"
                      ? "квартира"
                      : "апартамент";

                  return (
                    <div
                      key={request.id}
                      className="rounded-xl border border-blue-100 bg-white p-3"
                    >
                      <p className="font-semibold text-slate-800">
                        {name}
                      </p>

                      <p className="mt-1 text-sm text-slate-600">
                        {requestUnitName} №{request.unitNumber}
                      </p>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleUnitRequest(request.id, "approve")
                          }
                          disabled={requestActionId !== null}
                          className="rounded-xl bg-green-700 py-2 text-sm font-bold text-white disabled:opacity-50"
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
                          className="rounded-xl bg-red-600 py-2 text-sm font-bold text-white disabled:opacity-50"
                        >
                          Отклонить
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

        {requestMessage && (
          <p className="mt-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-800">
            {requestMessage}
          </p>
        )}

        <a
          href="/"
          className="mt-6 block rounded-xl bg-slate-800 py-3 text-center font-semibold text-white"
        >
          Вернуться к бронированию
        </a>
      </div>
    </main>
  );
}