"use client";

import { useCallback, useEffect, useState } from "react";

type Platform = "telegram" | "max";
type UnitType = "flat" | "apartment";

type WebApp = {
  initData?: string;
  ready?: () => void;
  expand?: () => void;
};

type Membership = {
  id: number;
  status: "active" | "pending";
  unitType: UnitType;
  unitNumber: number;
  unitLetter?: string;
};

type UnitRequest = {
  id: number;
  platform: Platform;
  unitId: number;
  firstName: string;
  unitType: UnitType | null;
  unitNumber: number | null;
  unitLetter?: string;
  createdAt?: string;
};

type UnitMember = {
  id: number;
  platform: Platform;
  firstName: string;
  createdAt?: string;
};

type BookingHistoryItem = {
  id: number;
  gazeboNumber: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
  status: "completed" | "cancelled";
  createdAt: string;
  cancelledAt: string | null;
  cancelledByName: string | null;
  cancelledByRole: string | null;
};

type Confirmation =
  | { type: "disconnect" }
  | { type: "removeMember"; member: UnitMember }
  | null;

const LETTERED_APARTMENTS = [10, 14, 22, 39, 43];
const APARTMENT_LETTER = "А";

async function readResponse(response: Response) {
  const text = await response.text();

  let result: any;

  try {
    result = text ? JSON.parse(text) : {};
  } catch {
    throw new Error("Сервер вернул некорректный ответ.");
  }

  if (!response.ok) {
    throw new Error(
      result?.error ||
        result?.message ||
        `Ошибка сервера (${response.status})`
    );
  }

  return result;
}

export default function ProfilePage() {
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [initData, setInitData] = useState("");
  const [appReady, setAppReady] = useState(false);
  const [checking, setChecking] = useState(true);

  const [membership, setMembership] = useState<Membership | null>(null);
  const [membershipLoading, setMembershipLoading] = useState(true);

  const [unitType, setUnitType] = useState<UnitType>("flat");
  const [unitNumber, setUnitNumber] = useState("");

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [requests, setRequests] = useState<UnitRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);

  const [members, setMembers] = useState<UnitMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);

  const [history, setHistory] = useState<BookingHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const [deletingMemberId, setDeletingMemberId] =
    useState<number | null>(null);

  const [confirmation, setConfirmation] =
    useState<Confirmation>(null);

  const [actionLoading, setActionLoading] = useState(false);

  const [processingRequestKey, setProcessingRequestKey] =
    useState<string | null>(null);

  const api = platform === "max" ? "/api/max" : "/api";
  const maxNumber = unitType === "flat" ? 136 : 56;
  const platformTitle = platform === "max" ? "MAX" : "Telegram";

  // Список помещений для выбора.
  const unitOptions =
    unitType === "flat"
      ? Array.from({ length: 136 }, (_, index) => ({
          value: `${index + 1}|`,
          label: String(index + 1),
        }))
      : [
          ...Array.from({ length: 56 }, (_, index) => ({
            value: `${index + 1}|`,
            label: String(index + 1),
          })),
          ...LETTERED_APARTMENTS.map((number) => ({
            value: `${number}|${APARTMENT_LETTER}`,
            label: `${number}${APARTMENT_LETTER}`,
          })),
        ];

  // Определение платформы.
  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function initialize() {
      if (cancelled) return;

      try {
        const appWindow = window as unknown as {
          Telegram?: { WebApp?: WebApp };
          WebApp?: WebApp;
        };

        const telegram = appWindow.Telegram?.WebApp;
        const max = appWindow.WebApp;

        let detectedPlatform: Platform | null = null;
        let app: WebApp | undefined;

        if (telegram?.initData) {
          detectedPlatform = "telegram";
          app = telegram;
        } else if (max?.initData) {
          detectedPlatform = "max";
          app = max;
        }

        if (!detectedPlatform || !app?.initData) {
          attempts++;

          if (attempts < 50) {
            timer = setTimeout(initialize, 200);
            return;
          }

          setError(
            "Не удалось получить данные приложения. Закройте профиль и откройте его снова через MAX или Telegram."
          );
          setChecking(false);
          setMembershipLoading(false);
          return;
        }

        try {
          app.ready?.();
          app.expand?.();
        } catch (bridgeError) {
          console.warn("Ошибка Bridge:", bridgeError);
        }

        setPlatform(detectedPlatform);
        setInitData(app.initData);
        setAppReady(true);
        setChecking(false);
      } catch (initializationError) {
        console.error(initializationError);
        setError("Не удалось запустить профиль.");
        setChecking(false);
        setMembershipLoading(false);
      }
    }

    initialize();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Авторизация MAX.
  const authenticateMax = useCallback(async (data: string) => {
    const response = await fetch("/api/max/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: data }),
    });

    const result = await readResponse(response);

    if (!result.success) {
      throw new Error(result.error || "Не удалось авторизоваться в MAX.");
    }
  }, []);

  // Загрузка привязки.
  const loadMembership = useCallback(
    async (data: string, currentPlatform: Platform) => {
      const currentApi =
        currentPlatform === "max" ? "/api/max" : "/api";

      const response = await fetch(
        `${currentApi}/unit?initData=${encodeURIComponent(data)}`
      );

      const result = await readResponse(response);

      if (!result.success) {
        throw new Error(result.error || "Не удалось загрузить привязку.");
      }

      setMembership(result.membership ?? null);
    },
    []
  );

  // Загрузка заявок.
  const loadRequests = useCallback(
    async (data: string, currentPlatform: Platform) => {
      const currentApi =
        currentPlatform === "max" ? "/api/max" : "/api";

      setRequestsLoading(true);

      try {
        const response = await fetch(
          `${currentApi}/unit-requests?initData=${encodeURIComponent(data)}`
        );

        const result = await readResponse(response);
        setRequests(result.requests ?? []);
      } finally {
        setRequestsLoading(false);
      }
    },
    []
  );

  // Загрузка участников.
  const loadMembers = useCallback(
    async (data: string, currentPlatform: Platform) => {
      const currentApi =
        currentPlatform === "max" ? "/api/max" : "/api";

      setMembersLoading(true);

      try {
        const response = await fetch(
          `${currentApi}/unit/members?initData=${encodeURIComponent(data)}`
        );

        const result = await readResponse(response);

        if (!result.success) {
          throw new Error(result.error || "Не удалось загрузить участников.");
        }

        setMembers(result.members ?? []);
      } finally {
        setMembersLoading(false);
      }
    },
    []
  );

  // Загрузка истории бронирований.
  const loadHistory = useCallback(
    async (data: string, currentPlatform: Platform) => {
      const currentApi =
        currentPlatform === "max" ? "/api/max" : "/api";

      setHistoryLoading(true);
      setHistoryError("");

      try {
        const response = await fetch(
          `${currentApi}/bookings/history?initData=${encodeURIComponent(data)}`
        );

        const result = await readResponse(response);

        if (!result.success) {
          throw new Error(
            result.error || "Не удалось загрузить историю бронирований."
          );
        }

        setHistory(result.history ?? []);
      } catch (loadError) {
        console.error("Ошибка загрузки истории:", loadError);

        setHistoryError(
          loadError instanceof Error
            ? loadError.message
            : "Не удалось загрузить историю бронирований."
        );
      } finally {
        setHistoryLoading(false);
      }
    },
    []
  );

  // Первоначальная загрузка.
  useEffect(() => {
    if (!appReady || !initData || !platform) return;

    const currentPlatform = platform;
    let cancelled = false;

    async function initializeProfile() {
      setMembershipLoading(true);
      setError("");

      try {
        if (currentPlatform === "max") {
          await authenticateMax(initData);
        }

        if (cancelled) return;

        // Заявки загружаются независимо от привязки.
        void loadRequests(initData, currentPlatform).catch(
          (loadError) => {
            console.error("Ошибка загрузки заявок:", loadError);

            if (!cancelled) {
              setMessage(
                loadError instanceof Error
                  ? loadError.message
                  : "Не удалось загрузить заявки."
              );
            }
          }
        );

        // Не ждём загрузки заявок для отображения привязки.
        await loadMembership(initData, currentPlatform);
      } catch (loadError) {
        console.error("Ошибка загрузки профиля:", loadError);

        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Не удалось загрузить профиль."
          );
        }
      } finally {
        if (!cancelled) setMembershipLoading(false);
      }
    }

    initializeProfile();

    return () => {
      cancelled = true;
    };
  }, [
    appReady,
    initData,
    platform,
    authenticateMax,
    loadMembership,
    loadRequests,
  ]);

  // Загрузка участников.
  useEffect(() => {
    if (
      !appReady ||
      !initData ||
      !platform ||
      membershipLoading
    ) {
      return;
    }

    const currentPlatform = platform;
    let cancelled = false;

    async function initializeMembers() {
      if (membership?.status !== "active") {
        setMembers([]);
        return;
      }

      try {
        await loadMembers(initData, currentPlatform);
      } catch (loadError) {
        if (!cancelled) {
          setMessage(
            loadError instanceof Error
              ? loadError.message
              : "Не удалось загрузить участников."
          );
        }
      }
    }

    initializeMembers();

    return () => {
      cancelled = true;
    };
  }, [
    appReady,
    initData,
    platform,
    membership,
    membershipLoading,
    loadMembers,
  ]);

  // Автоматическая загрузка истории после получения привязки.
  useEffect(() => {
    if (
      !appReady ||
      !initData ||
      !platform ||
      membershipLoading
    ) {
      return;
    }

    if (membership?.status !== "active") {
      setHistory([]);
      setHistoryError("");
      return;
    }

    loadHistory(initData, platform);
  }, [
    appReady,
    initData,
    platform,
    membership,
    membershipLoading,
    loadHistory,
  ]);

  // Обновление профиля.
  async function reloadProfile() {
    if (!initData || !platform) return;

    const currentPlatform = platform;

    setError("");
    setMessage("");
    setMembershipLoading(true);

    try {
      if (currentPlatform === "max") {
        await authenticateMax(initData);
      }

      // Список заявок обновляется параллельно.
      void loadRequests(initData, currentPlatform).catch(
        (loadError) => {
          console.error("Ошибка обновления заявок:", loadError);
          setMessage(
            loadError instanceof Error
              ? loadError.message
              : "Не удалось обновить заявки."
          );
        }
      );

      await loadMembership(initData, currentPlatform);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Не удалось обновить профиль."
      );
    } finally {
      setMembershipLoading(false);
    }
  }

  // Привязка помещения.
  async function connectUnit() {
    if (!initData || !platform) return;

    const currentPlatform = platform;
    const currentApi =
      currentPlatform === "max" ? "/api/max" : "/api";

    if (!unitNumber) {
      setMessage("Выберите номер помещения.");
      return;
    }

    const [numberValue, letterValue = ""] = unitNumber.split("|");
    const number = Number(numberValue);
    const unitLetter = letterValue;

    if (
      !Number.isInteger(number) ||
      number < 1 ||
      (unitType === "flat" && number > maxNumber) ||
      (unitType === "flat" && unitLetter !== "") ||
      (unitType === "apartment" &&
        unitLetter === "" &&
        number > 56) ||
      (unitType === "apartment" &&
        unitLetter === APARTMENT_LETTER &&
        !LETTERED_APARTMENTS.includes(number)) ||
      !["", APARTMENT_LETTER].includes(unitLetter)
    ) {
      setMessage("Выберите существующее помещение.");
      return;
    }

    setMembershipLoading(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${currentApi}/unit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          initData,
          unitType,
          unitNumber: number,
          unitLetter,
        }),
      });

      const result = await readResponse(response);

      if (!result.success) {
        throw new Error(result.error || "Не удалось привязать помещение.");
      }

      setMessage(result.message || "Заявка отправлена.");

      await Promise.all([
        loadMembership(initData, currentPlatform),
        loadRequests(initData, currentPlatform),
      ]);
    } catch (connectError) {
      setMessage(
        connectError instanceof Error
          ? connectError.message
          : "Произошла ошибка."
      );
    } finally {
      setMembershipLoading(false);
    }
  }

  // Отвязка помещения.
  async function disconnectUnit() {
    if (!initData || !platform || actionLoading) return;

    const currentPlatform = platform;
    const currentApi =
      currentPlatform === "max" ? "/api/max" : "/api";

    setActionLoading(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${currentApi}/unit`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initData }),
      });

      const result = await readResponse(response);

      if (!result.success) {
        throw new Error(result.error || "Не удалось отвязать помещение.");
      }

      setConfirmation(null);
      setMessage(result.message || "Помещение отвязано.");

      await Promise.all([
        loadMembership(initData, currentPlatform),
        loadRequests(initData, currentPlatform),
      ]);
    } catch (disconnectError) {
      setMessage(
        disconnectError instanceof Error
          ? disconnectError.message
          : "Произошла ошибка."
      );
    } finally {
      setActionLoading(false);
    }
  }

  // Удаление другого участника.
  async function removeMember(member: UnitMember) {
    if (!initData || !platform || actionLoading) return;

    const currentPlatform = platform;
    const currentApi =
      currentPlatform === "max" ? "/api/max" : "/api";

    const memberPlatform = member.platform || "telegram";

    setActionLoading(true);
    setDeletingMemberId(member.id);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${currentApi}/unit/members`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          initData,
          memberId: member.id,
          memberPlatform,
        }),
      });

      const result = await readResponse(response);

      if (!result.success) {
        throw new Error(result.error || "Не удалось удалить участника.");
      }

      setConfirmation(null);
      setMessage(result.message || "Привязка участника удалена.");

      await loadMembers(initData, currentPlatform);
    } catch (removeError) {
      setMessage(
        removeError instanceof Error
          ? removeError.message
          : "Не удалось удалить участника."
      );
    } finally {
      setActionLoading(false);
      setDeletingMemberId(null);
    }
  }

  // Обработка заявки.
  async function handleRequest(
    request: UnitRequest,
    action: "approve" | "reject"
  ) {
    if (!initData || !platform || processingRequestKey) return;

    const currentPlatform = platform;
    const currentApi =
      currentPlatform === "max" ? "/api/max" : "/api";

    const requestKey = `${request.platform}-${request.id}`;

    setProcessingRequestKey(requestKey);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${currentApi}/unit-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          initData,
          requestId: request.id,
          action,
          platform: request.platform,
        }),
      });

      const result = await readResponse(response);

      if (!result.success) {
        throw new Error(result.error || "Не удалось обработать заявку.");
      }

      // Сразу убираем обработанную заявку из интерфейса.
      setRequests((currentRequests) =>
        currentRequests.filter(
          (item) =>
            !(
              item.id === request.id &&
              item.platform === request.platform
            )
        )
      );

      setMessage(result.message || "Заявка обработана.");

      // Обновляем данные в фоне, не задерживая интерфейс.
      void loadRequests(initData, currentPlatform).catch(
        (loadError) => {
          console.error("Ошибка обновления заявок:", loadError);
        }
      );

      // При подтверждении обновляем список участников.
      if (action === "approve") {
        void loadMembers(initData, currentPlatform).catch(
          (loadError) => {
            console.error("Ошибка обновления участников:", loadError);
          }
        );
      }
    } catch (requestError) {
      setMessage(
        requestError instanceof Error
          ? requestError.message
          : "Произошла ошибка."
      );
    } finally {
      setProcessingRequestKey(null);
    }
  }

  const unitTitle =
    membership?.unitType === "flat"
      ? "Квартира"
      : "Апартамент";

  const platformLabel = (value: Platform) =>
    value === "max" ? "MAX" : "Telegram";

  // Форматирование даты бронирования.
  function formatBookingDate(value: string) {
    const parts = value.split("-");

    if (parts.length !== 3) return value;

    return `${parts[2]}.${parts[1]}.${parts[0]}`;
  }

  // Форматирование времени использования беседки.
  function formatBookingTime(value: string) {
    return value.slice(0, 5);
  }

  // Форматирование даты и времени создания или отмены.
  function formatHistoryDateTime(value: string | null) {
    if (!value) {
      return "Данные не сохранены";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Данные не сохранены";
    }

    return new Intl.DateTimeFormat("ru-RU", {
      timeZone: "Europe/Moscow",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  // Встроенное подтверждение отвязки.
  function renderDisconnectConfirmation() {
    if (confirmation?.type !== "disconnect") return null;

    return (
      <div className="mt-4 rounded-xl border-2 border-red-300 bg-red-50 p-4">
        <p className="font-bold text-red-950">
          Подтвердите отвязку помещения
        </p>

        <p className="mt-2 text-sm leading-5 text-red-900">
          Вы действительно хотите отвязать свой аккаунт от помещения?
          Для повторного бронирования потребуется снова привязать помещение.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={actionLoading}
            onClick={() => setConfirmation(null)}
            className="rounded-xl border border-slate-300 bg-white py-3 font-bold text-slate-800 disabled:opacity-50"
          >
            Не отвязывать
          </button>

          <button
            type="button"
            disabled={actionLoading}
            onClick={disconnectUnit}
            className="rounded-xl bg-red-700 py-3 font-bold text-white disabled:opacity-50"
          >
            {actionLoading ? "Выполняем..." : "Да, отвязать"}
          </button>
        </div>
      </div>
    );
  }

  // Встроенное подтверждение удаления участника.
  function renderMemberConfirmation(member: UnitMember) {
    if (
      confirmation?.type !== "removeMember" ||
      confirmation.member.id !== member.id ||
      confirmation.member.platform !== member.platform
    ) {
      return null;
    }

    return (
      <div className="mt-4 rounded-xl border-2 border-red-300 bg-red-50 p-4">
        <p className="font-bold text-red-950">
          Подтвердите удаление привязки
        </p>

        <p className="mt-2 text-sm leading-5 text-red-900">
          Удалить привязку аккаунта пользователя «
          {member.firstName || "Жилец"}» через{" "}
          {platformLabel(member.platform)}?
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={actionLoading}
            onClick={() => setConfirmation(null)}
            className="rounded-xl border border-slate-300 bg-white py-3 font-bold text-slate-800 disabled:opacity-50"
          >
            Не удалять
          </button>

          <button
            type="button"
            disabled={actionLoading}
            onClick={() => removeMember(member)}
            className="rounded-xl bg-red-700 py-3 font-bold text-white disabled:opacity-50"
          >
            {actionLoading ? "Удаляем..." : "Да, удалить"}
          </button>
        </div>
      </div>
    );
  }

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

          {platform && (
            <p className="mt-3 inline-block rounded-full bg-green-700 px-4 py-1 text-xs font-bold">
              Вы вошли через {platformTitle}
            </p>
          )}
        </header>

        <div className="p-4">
          <a
            href="/"
            className="mb-5 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
          >
            ← Вернуться к бронированию
          </a>

          {checking && (
            <div className="rounded-xl bg-blue-50 p-4 text-sm font-medium text-blue-900">
              Подключаемся к приложению...
            </div>
          )}

          {!checking && !appReady && (
            <div className="rounded-xl bg-red-50 p-4 text-sm font-medium text-red-900">
              {error || "Не удалось подключиться к приложению."}
            </div>
          )}

          {appReady && membershipLoading && (
            <div className="rounded-xl bg-blue-50 p-4 text-sm font-medium text-blue-900">
              Загружаем привязку помещения...
            </div>
          )}

          {error && appReady && (
            <div className="mb-4 rounded-xl border border-red-300 bg-red-50 p-4 text-sm font-medium text-red-900">
              {error}

              <button
                type="button"
                onClick={reloadProfile}
                className="mt-3 block w-full rounded-xl bg-red-700 py-3 font-bold text-white"
              >
                Попробовать снова
              </button>
            </div>
          )}

          {appReady &&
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
                      {membership.unitLetter || ""}
                    </p>
                  </div>

                  <p className="mt-4 text-sm font-medium text-green-950">
                    Вы можете бронировать беседки.
                  </p>

                  <button
                    type="button"
                    onClick={() =>
                      setConfirmation({ type: "disconnect" })
                    }
                    disabled={actionLoading}
                    className="mt-5 w-full rounded-xl border-2 border-red-700 bg-white py-3 font-bold text-red-800 disabled:opacity-50"
                  >
                    Отвязать помещение
                  </button>

                  {renderDisconnectConfirmation()}
                </section>

                <section className="mt-6 rounded-2xl border border-purple-300 bg-purple-50 p-5">
                  <div className="text-center text-3xl">👥</div>

                  <h2 className="mt-3 text-center text-lg font-bold text-purple-950">
                    Участники помещения
                  </h2>

                  <p className="mt-2 text-center text-sm text-purple-900">
                    Здесь отображаются привязанные аккаунты Telegram и MAX.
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
                        key={`${member.platform}-${member.id}`}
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

                            <p className="mt-1 text-xs font-medium text-purple-800">
                              {platformLabel(member.platform)} · Аккаунт привязан
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setConfirmation({
                              type: "removeMember",
                              member,
                            })
                          }
                          disabled={actionLoading}
                          className="mt-4 w-full rounded-xl border-2 border-red-600 bg-white py-3 font-bold text-red-700 disabled:opacity-50"
                        >
                          {deletingMemberId === member.id
                            ? "Удаляем..."
                            : "Удалить привязку"}
                        </button>

                        {renderMemberConfirmation(member)}
                      </div>
                    ))}

                  <button
                    type="button"
                    onClick={() => {
                      if (platform) {
                        loadMembers(initData, platform);
                      }
                    }}
                    disabled={membersLoading}
                    className="mt-4 w-full rounded-xl bg-purple-800 py-3 font-bold text-white disabled:opacity-50"
                  >
                    Обновить список
                  </button>
                </section>
              </>
            )}

          {appReady &&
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
                  Владелец первого аккаунта должен подтвердить заявку.
                </p>

                <button
                  type="button"
                  onClick={() =>
                    setConfirmation({ type: "disconnect" })
                  }
                  disabled={actionLoading}
                  className="mt-5 w-full rounded-xl border-2 border-red-700 bg-white py-3 font-bold text-red-800 disabled:opacity-50"
                >
                  Отменить привязку
                </button>

                {renderDisconnectConfirmation()}
              </section>
            )}

          {appReady &&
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
                    setUnitType(event.target.value as UnitType);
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

                  {unitOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>

                {unitType === "apartment" && (
                  <p className="mt-2 text-xs text-slate-600">
                    В списке также доступны апартаменты с литерой «А»:
                    10А, 14А, 22А, 39А и 43А.
                  </p>
                )}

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

          {appReady && (
            <section className="mt-6 rounded-2xl border border-blue-300 bg-blue-50 p-5">
              <h2 className="text-lg font-bold text-blue-950">
                Заявки на привязку
              </h2>

              <p className="mt-2 text-sm font-medium text-blue-900">
                Здесь отображаются заявки от пользователей Telegram и MAX.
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

                  const requestKey =
                    `${request.platform}-${request.id}`;

                  const requestProcessing =
                    processingRequestKey === requestKey;

                  return (
                    <div
                      key={requestKey}
                      className="mt-4 rounded-xl border border-blue-200 bg-white p-4"
                    >
                      <p className="font-bold text-slate-900">
                        Заявка #{request.id}
                      </p>

                      <p className="mt-1 text-xs font-medium text-blue-800">
                        Отправлена через {platformLabel(request.platform)}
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
                            ? `${requestUnitTitle} №${request.unitNumber}${request.unitLetter || ""}`
                            : "Номер не указан"}
                        </p>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={Boolean(processingRequestKey)}
                          onClick={() =>
                            handleRequest(request, "approve")
                          }
                          className="rounded-xl bg-green-800 py-3 font-bold text-white disabled:opacity-50"
                        >
                          {requestProcessing
                            ? "Обрабатываем..."
                            : "Подтвердить"}
                        </button>

                        <button
                          type="button"
                          disabled={Boolean(processingRequestKey)}
                          onClick={() =>
                            handleRequest(request, "reject")
                          }
                          className="rounded-xl bg-red-700 py-3 font-bold text-white disabled:opacity-50"
                        >
                          {requestProcessing
                            ? "Обрабатываем..."
                            : "Отклонить"}
                        </button>
                      </div>
                    </div>
                  );
                })}
            </section>
          )}

          {/* История бронирований */}
          {appReady &&
            !membershipLoading &&
            !error &&
            membership?.status === "active" && (
              <section className="mt-6 rounded-2xl border border-slate-300 bg-slate-50 p-5">
                <div className="text-center text-3xl">📚</div>

                <h2 className="mt-3 text-center text-lg font-bold text-slate-950">
                  История бронирований
                </h2>

                <p className="mt-2 text-center text-sm text-slate-600">
                  Завершённые и отменённые бронирования вашего помещения.
                </p>

                {historyLoading && (
                  <p className="mt-4 text-center text-sm text-slate-600">
                    Загружаем историю...
                  </p>
                )}

                {historyError && (
                  <div className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3">
                    <p className="text-sm font-medium text-red-800">
                      {historyError}
                    </p>

                    <button
                      type="button"
                      onClick={() => {
                        if (platform) {
                          loadHistory(initData, platform);
                        }
                      }}
                      disabled={historyLoading}
                      className="mt-3 w-full rounded-xl bg-red-700 py-3 font-bold text-white disabled:opacity-50"
                    >
                      Повторить загрузку
                    </button>
                  </div>
                )}

                {!historyLoading &&
                  !historyError &&
                  history.length === 0 && (
                    <div className="mt-4 rounded-xl bg-white p-4 text-center">
                      <p className="text-sm font-medium text-slate-700">
                        История бронирований пока пуста.
                      </p>
                    </div>
                  )}

                {!historyLoading &&
                  history.map((booking) => (
                    <div
                      key={booking.id}
                      className="mt-4 rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-slate-900">
                          Беседка №{booking.gazeboNumber}
                        </p>

                        {booking.status === "completed" ? (
                          <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-bold text-green-800">
                            Завершено
                          </span>
                        ) : (
                          <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-800">
                            Отменено
                          </span>
                        )}
                      </div>

                      <div className="mt-3 rounded-xl bg-slate-50 p-3">
                        <p className="text-sm text-slate-600">
                          Дата бронирования:
                        </p>

                        <p className="mt-1 font-bold text-slate-900">
                          {formatBookingDate(booking.bookingDate)}
                        </p>

                        <p className="mt-3 text-sm text-slate-600">
                          Время использования:
                        </p>

                        <p className="mt-1 font-bold text-slate-900">
                          {formatBookingTime(booking.startTime)}
                          {" — "}
                          {formatBookingTime(booking.endTime)}
                        </p>

                        <p className="mt-3 text-sm text-slate-600">
                          Бронь создана:
                        </p>

                        <p className="mt-1 font-bold text-slate-900">
                          {formatHistoryDateTime(booking.createdAt)}
                        </p>

                        {booking.status === "cancelled" && (
                          <>
                            <div className="my-3 border-t border-slate-200" />

                            <p className="text-sm text-slate-600">
                              Бронь отменена:
                            </p>

                            <p className="mt-1 font-bold text-slate-900">
                              {formatHistoryDateTime(booking.cancelledAt)}
                            </p>

                            <p className="mt-3 text-sm text-slate-600">
                              Кто отменил:
                            </p>

                            <p className="mt-1 font-bold text-slate-900">
                              {booking.cancelledByName || "Данные не сохранены"}
                            </p>

                            <p className="mt-1 text-xs font-medium text-slate-600">
                              {booking.cancelledByRole || "Данные не сохранены"}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                  ))}

                <button
                  type="button"
                  onClick={() => {
                    if (platform) {
                      loadHistory(initData, platform);
                    }
                  }}
                  disabled={historyLoading}
                  className="mt-4 w-full rounded-xl bg-slate-800 py-3 font-bold text-white disabled:opacity-50"
                >
                  {historyLoading ? "Обновляем..." : "Обновить историю"}
                </button>
              </section>
            )}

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
