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
  unitId: number;
  firstName: string;
  unitType: "flat" | "apartment" | null;
  unitNumber: number | null;
  createdAt?: string;
};

type UnitMember = {
  id: number;
  firstName: string;
  createdAt?: string;
};

export default function ProfilePage() {
  const [initData, setInitData] = useState("");
  const [telegramReady, setTelegramReady] = useState(false);
  const [telegramChecking, setTelegramChecking] = useState(true);

  const [membership, setMembership] = useState<Membership | null>(null);
  const [membershipLoading, setMembershipLoading] = useState(true);

  const [unitType, setUnitType] = useState<"flat" | "apartment">("flat");
  const [unitNumber, setUnitNumber] = useState("");

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [requests, setRequests] = useState<UnitRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);

  const [members, setMembers] = useState<UnitMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [deletingMemberId, setDeletingMemberId] = useState<number | null>(null);

  const maxNumber = unitType === "flat" ? 136 : 56;

  // Инициализация Telegram
  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function initialize() {
      const telegram = window.Telegram?.WebApp;
      const data = telegram?.initData;

      if (!telegram || !data) {
        attempts++;

        if (attempts < 50 && !cancelled) {
          timer = setTimeout(initialize, 200);
        } else if (!cancelled) {
          setTelegramChecking(false);
          setMembershipLoading(false);
          setError("Откройте приложение через Telegram.");
        }

        return;
      }

      if (cancelled) return;

      telegram.ready();
      telegram.expand();

      setInitData(data);
      setTelegramReady(true);
      setTelegramChecking(false);
    }

    initialize();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Загрузка привязки
  async function loadMembership(data = initData) {
    if (!data) return;

    setMembershipLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/unit?initData=${encodeURIComponent(data)}`
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось загрузить привязку"
        );
      }

      setMembership(result.membership ?? null);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Ошибка загрузки профиля"
      );
    } finally {
      setMembershipLoading(false);
    }
  }

  // Загрузка заявок
  async function loadRequests(data = initData) {
    if (!data) return;

    setRequestsLoading(true);

    try {
      const response = await fetch(
        `/api/unit-requests?initData=${encodeURIComponent(data)}`
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Не удалось загрузить заявки"
        );
      }

      setRequests(result.requests ?? []);
    } catch (error) {
      console.error("Ошибка загрузки заявок:", error);
    } finally {
      setRequestsLoading(false);
    }
  }

  // Загрузка участников помещения
  async function loadMembers(data = initData) {
    if (!data) return;

    setMembersLoading(true);

    try {
      const response = await fetch(
        `/api/unit/members?initData=${encodeURIComponent(data)}`
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось загрузить участников"
        );
      }

      setMembers(result.members ?? []);
    } catch (error) {
      console.error("Ошибка загрузки участников:", error);
    } finally {
      setMembersLoading(false);
    }
  }

  useEffect(() => {
    if (telegramReady && initData) {
      loadMembership(initData);
      loadRequests(initData);
    }
  }, [telegramReady, initData]);

  // Загружаем участников после получения активной привязки
  useEffect(() => {
    if (
      telegramReady &&
      initData &&
      !membershipLoading
    ) {
      if (membership?.status === "active") {
        loadMembers(initData);
      } else {
        setMembers([]);
      }
    }
  }, [telegramReady, initData, membership, membershipLoading]);

  // Привязка помещения
  async function connectUnit() {
    if (!initData || !telegramReady) {
      setMessage("Не удалось подключиться к Telegram.");
      return;
    }

    if (!unitNumber) {
      setMessage("Выберите номер помещения.");
      return;
    }

    const number = Number(unitNumber);
    const max = unitType === "flat" ? 136 : 56;

    if (
      !Number.isInteger(number) ||
      number < 1 ||
      number > max
    ) {
      setMessage(`Выберите номер от 1 до ${max}.`);
      return;
    }

    setMembershipLoading(true);
    setMessage("");
    setError("");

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

      setMessage(result.message || "Заявка отправлена.");

      await loadMembership();
      await loadRequests();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка"
      );
    } finally {
      setMembershipLoading(false);
    }
  }

  // Отвязка собственного аккаунта
  async function disconnectUnit() {
    if (!initData) return;

    const confirmed = window.confirm(
      "Вы действительно хотите отвязать помещение?"
    );

    if (!confirmed) return;

    setMembershipLoading(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch("/api/unit", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ initData }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось отвязать помещение"
        );
      }

      setMessage(result.message || "Помещение отвязано.");

      await loadMembership();
      await loadRequests();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка"
      );
    } finally {
      setMembershipLoading(false);
    }
  }

  // Удаление другого участника помещения
  async function removeMember(member: UnitMember) {
    if (!initData) return;

    const confirmed = window.confirm(
      `Вы действительно хотите удалить привязку пользователя "${member.firstName}" к вашему помещению?`
    );

    if (!confirmed) return;

    setDeletingMemberId(member.id);
    setMessage("");
    setError("");

    try {
      const response = await fetch("/api/unit/members", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          memberId: member.id,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось удалить участника"
        );
      }

      setMessage(
        result.message || "Привязка участника удалена."
      );

      await loadMembers();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось удалить участника"
      );
    } finally {
      setDeletingMemberId(null);
    }
  }

  // Подтверждение или отклонение заявки второго аккаунта
  async function handleRequest(
    requestId: number,
    action: "approve" | "reject"
  ) {
    if (!initData) return;

    setMessage("");
    setError("");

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

      setMessage(result.message || "Заявка обработана.");

      await loadMembership();
      await loadRequests();
      await loadMembers();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка"
      );
    }
  }

  const unitTitle =
    membership?.unitType === "flat"
      ? "Квартира"
      : "Апартамент";

  return (
    <main className="min-h-screen bg-slate-100 px-3 py-6">
      <div className="mx-auto max-w-md overflow-hidden rounded-3xl bg-white shadow-lg">
        <header className="bg-green-800 px-5 py-7 text-center text-white">
          <div className="text-4xl">👤</div>

          <h1 className="mt-2 text-2xl font-bold">
            Мой профиль
          </h1>

          <p className="mt-2 text-sm text-green-100">
            Управление привязкой помещения
          </p>
        </header>

        <div className="p-4">
          <a
            href="/"
            className="mb-5 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
          >
            ← Вернуться к бронированию
          </a>

          {/* Telegram */}
          {telegramChecking && (
            <div className="rounded-xl bg-blue-50 p-4 text-sm font-medium text-blue-900">
              Подключаемся к Telegram...
            </div>
          )}

          {!telegramChecking && !telegramReady && (
            <div className="rounded-xl bg-red-50 p-4 text-sm font-medium text-red-900">
              Не удалось подключиться к Telegram. Откройте приложение через бота.
            </div>
          )}

          {/* Загрузка */}
          {telegramReady && membershipLoading && (
            <div className="rounded-xl bg-blue-50 p-4 text-sm font-medium text-blue-900">
              Загружаем профиль...
            </div>
          )}

          {/* Ошибка */}
          {error && (
            <div className="mb-4 rounded-xl border border-red-300 bg-red-50 p-4 text-sm font-medium text-red-900">
              {error}

              <button
                type="button"
                onClick={() => {
                  loadMembership();
                  loadRequests();
                  loadMembers();
                }}
                className="mt-3 block w-full rounded-xl bg-red-700 py-3 font-bold text-white"
              >
                Попробовать снова
              </button>
            </div>
          )}

          {/* Активная привязка */}
          {telegramReady &&
            !membershipLoading &&
            !error &&
            membership?.status === "active" && (
              <>
                <section className="rounded-2xl border border-green-300 bg-green-50 p-5">
                  <div className="text-center text-4xl">🏠</div>

                  <h2 className="mt-3 text-center text-lg font-bold text-green-950">
                    Помещение привязано
                  </h2>

                  <div className="mt-4 rounded-xl bg-white p-4 text-center">
                    <p className="text-sm font-medium text-slate-700">
                      Ваше помещение
                    </p>

                    <p className="mt-2 text-2xl font-bold text-slate-900">
                      {unitTitle} №{membership.unitNumber}
                    </p>
                  </div>

                  <p className="mt-4 text-sm font-medium text-green-950">
                    Вы можете бронировать беседки.
                  </p>

                  <button
                    type="button"
                    onClick={disconnectUnit}
                    className="mt-5 w-full rounded-xl border-2 border-red-700 bg-white py-3 font-bold text-red-800"
                  >
                    Отвязать помещение
                  </button>
                </section>

                {/* Участники помещения */}
                <section className="mt-6 rounded-2xl border border-purple-300 bg-purple-50 p-5">
                  <div className="text-center text-3xl">
                    👥
                  </div>

                  <h2 className="mt-3 text-center text-lg font-bold text-purple-950">
                    Участники помещения
                  </h2>

                  <p className="mt-2 text-center text-sm text-purple-900">
                    Здесь отображаются другие Telegram-аккаунты, привязанные к вашему помещению.
                  </p>

                  {membersLoading && (
                    <p className="mt-4 text-center text-sm text-purple-900">
                      Загружаем участников...
                    </p>
                  )}

                  {!membersLoading && members.length === 0 && (
                    <div className="mt-4 rounded-xl bg-white p-4 text-center">
                      <p className="text-sm font-medium text-slate-700">
                        Других привязанных участников пока нет.
                      </p>
                    </div>
                  )}

                  {!membersLoading &&
                    members.map((member) => (
                      <div
                        key={member.id}
                        className="mt-4 rounded-xl border border-purple-200 bg-white p-4"
                      >
                        <div className="flex items-center gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-purple-100 text-xl">
                            👤
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="break-words font-bold text-slate-900">
                              {member.firstName || "Жилец"}
                            </p>

                            <p className="mt-1 text-xs font-medium text-green-800">
                              Аккаунт привязан
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeMember(member)}
                          disabled={deletingMemberId === member.id}
                          className="mt-4 w-full rounded-xl border-2 border-red-600 bg-white py-3 font-bold text-red-700 disabled:opacity-50"
                        >
                          {deletingMemberId === member.id
                            ? "Удаляем..."
                            : "Удалить привязку"}
                        </button>
                      </div>
                    ))}

                  <button
                    type="button"
                    onClick={() => loadMembers()}
                    disabled={membersLoading}
                    className="mt-4 w-full rounded-xl bg-purple-800 py-3 font-bold text-white disabled:opacity-50"
                  >
                    Обновить список
                  </button>
                </section>
              </>
            )}

          {/* Ожидание подтверждения */}
          {telegramReady &&
            !membershipLoading &&
            !error &&
            membership?.status === "pending" && (
              <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5">
                <div className="text-center text-4xl">⏳</div>

                <h2 className="mt-3 text-center text-lg font-bold text-amber-950">
                  Ожидается подтверждение
                </h2>

                <p className="mt-3 text-sm font-medium text-amber-950">
                  Ваша заявка на привязку помещения отправлена.
                  Если помещение уже привязано к другому аккаунту,
                  владелец первого аккаунта должен подтвердить заявку.
                </p>

                <button
                  type="button"
                  onClick={disconnectUnit}
                  className="mt-5 w-full rounded-xl border-2 border-red-700 bg-white py-3 font-bold text-red-800"
                >
                  Отменить привязку
                </button>
              </section>
            )}

          {/* Форма привязки */}
          {telegramReady &&
            !membershipLoading &&
            !error &&
            !membership && (
              <section className="rounded-2xl border border-slate-300 bg-white p-5">
                <div className="text-center text-4xl">🏠</div>

                <h2 className="mt-3 text-center text-lg font-bold text-slate-900">
                  Привязать помещение
                </h2>

                <p className="mt-3 text-sm font-medium text-slate-800">
                  Укажите квартиру или апартамент, в котором вы проживаете.
                </p>

                <label className="mt-5 block text-sm font-bold text-slate-900">
                  Тип помещения
                </label>

                <select
                  value={unitType}
                  onChange={(event) => {
                    setUnitType(
                      event.target.value as "flat" | "apartment"
                    );
                    setUnitNumber("");
                    setMessage("");
                  }}
                  className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                >
                  <option value="flat">Квартира</option>
                  <option value="apartment">Апартамент</option>
                </select>

                <label className="mt-4 block text-sm font-bold text-slate-900">
                  Номер помещения
                </label>

                <select
                  value={unitNumber}
                  onChange={(event) => {
                    setUnitNumber(event.target.value);
                    setMessage("");
                  }}
                  className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                >
                  <option value="">Выберите номер</option>

                  {Array.from(
                    { length: maxNumber },
                    (_, index) => index + 1
                  ).map((number) => (
                    <option key={number} value={String(number)}>
                      {number}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={connectUnit}
                  disabled={membershipLoading || !unitNumber}
                  className="mt-5 w-full rounded-xl bg-green-800 py-3 font-bold text-white disabled:bg-slate-400"
                >
                  Привязать помещение
                </button>
              </section>
            )}

          {/* Заявки второго аккаунта */}
          {telegramReady && (
            <section className="mt-6 rounded-2xl border border-blue-300 bg-blue-50 p-5">
              <h2 className="text-lg font-bold text-blue-950">
                Заявки на привязку
              </h2>

              <p className="mt-2 text-sm font-medium text-blue-900">
                Другие жильцы хотят привязать помещение к своему Telegram.
              </p>

              {requestsLoading && (
                <p className="mt-4 text-sm text-blue-900">
                  Загружаем заявки...
                </p>
              )}

              {!requestsLoading && requests.length === 0 && (
                <p className="mt-4 text-sm text-slate-700">
                  Новых заявок нет.
                </p>
              )}

              {!requestsLoading &&
                requests.map((request) => {
                  const requestUnitTitle =
                    request.unitType === "flat"
                      ? "Квартира"
                      : request.unitType === "apartment"
                        ? "Апартамент"
                        : "Помещение";

                  return (
                    <div
                      key={request.id}
                      className="mt-4 rounded-xl border border-blue-200 bg-white p-4"
                    >
                      <p className="font-bold text-slate-900">
                        Заявка #{request.id}
                      </p>

                      <div className="mt-3 rounded-xl bg-slate-50 p-3">
                        <p className="text-sm text-slate-600">
                          Кто отправил заявку:
                        </p>

                        <p className="mt-1 text-lg font-bold text-slate-900">
                          {request.firstName || "Имя не указано"}
                        </p>

                        <p className="mt-3 text-sm text-slate-600">
                          На привязку помещения:
                        </p>

                        <p className="mt-1 font-bold text-slate-900">
                          {request.unitNumber !== null
                            ? `${requestUnitTitle} №${request.unitNumber}`
                            : "Номер не указан"}
                        </p>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleRequest(request.id, "approve")
                          }
                          className="rounded-xl bg-green-800 py-3 font-bold text-white"
                        >
                          Подтвердить
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleRequest(request.id, "reject")
                          }
                          className="rounded-xl bg-red-700 py-3 font-bold text-white"
                        >
                          Отклонить
                        </button>
                      </div>
                    </div>
                  );
                })}
            </section>
          )}

          {/* Сообщения */}
          {message && (
            <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm font-medium text-blue-900">
              {message}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}