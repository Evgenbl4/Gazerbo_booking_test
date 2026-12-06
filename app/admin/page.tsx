"use client";

import { useEffect, useState } from "react";

type Booking = {
  id: number;
  gazebo_number: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  status: string;
  created_at: string;
  cancelled_at: string | null;
  units:
    | {
        unit_type: string;
        unit_number: number;
        unit_letter?: string;
      }
    | {
        unit_type: string;
        unit_number: number;
        unit_letter?: string;
      }[]
    | null;
};

type GazeboBlock = {
  id: number;
  gazebo_number: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  reason: string | null;
};

type LogEntry = {
  id: number;
  actor_type: string;
  telegram_user_id: number | null;
  max_user_id: number | null;
  unit_id: number | null;
  action: string;
  booking_id: number | null;
  block_id: number | null;
  gazebo_number: number | null;
  booking_date: string | null;
  start_time: string | null;
  end_time: string | null;
  reason: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
  unit_type: string | null;
  unit_number: number | null;
  unit_letter: string | null;
  actor_name: string | null;
  booked_by_name: string | null;
  cancelled_by_name: string | null;
};

type MaintenanceStatus = {
  last_started_at: string | null;
  last_finished_at: string | null;
  success: boolean | null;
  deleted_logs: number;
  deleted_completed_bookings: number;
  deleted_cancelled_bookings: number;
  deleted_blocks: number;
  last_error: string | null;
};

type UnitMember = {
  id: number;
  unit_id: number;
  platform: "telegram" | "max";
  status: string;
  created_at: string | null;
  user_name: string;
  username: string | null;
};

type BoundUnit = {
  id: number;
  unit_type: string;
  unit_number: number;
  unit_letter: string | null;
  members: UnitMember[];
};

type AccessSettings = {
  access_code: string | null;
  instruction: string;
  updated_at: string;
};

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

export default function AdminPage() {
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [blocks, setBlocks] = useState<GazeboBlock[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [maintenance, setMaintenance] =
    useState<MaintenanceStatus | null>(null);
  const [initData, setInitData] = useState("");

  const [activeTab, setActiveTab] = useState<
    "management" | "logs" | "access" | "members"
  >("management");

  const [logSearch, setLogSearch] = useState("");
  const [logActionFilter, setLogActionFilter] = useState("all");
  const [logActorFilter, setLogActorFilter] = useState("all");
  const [logsLoading, setLogsLoading] = useState(false);

  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [removingBlockId, setRemovingBlockId] = useState<number | null>(null);
  const [blocking, setBlocking] = useState(false);

  const [gazeboNumber, setGazeboNumber] = useState("1");
  const [bookingDate, setBookingDate] = useState("");
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [reason, setReason] = useState("");

  const [accessCode, setAccessCode] = useState("");
  const [accessInstruction, setAccessInstruction] = useState("");
  const [accessSettingsLoading, setAccessSettingsLoading] = useState(false);
  const [accessSettingsSaving, setAccessSettingsSaving] = useState(false);
  const [accessSettingsLoaded, setAccessSettingsLoaded] = useState(false);
  const [accessUpdatedAt, setAccessUpdatedAt] = useState("");

  const [boundUnits, setBoundUnits] = useState<BoundUnit[]>([]);
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [membersLoading, setMembersLoading] = useState(false);
  const [unbindingId, setUnbindingId] = useState<string | null>(null);

  const loadBlocks = async (telegramInitData: string) => {
    const response = await fetch("/api/admin/blocks", {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-init-data": telegramInitData,
      },
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.error || "Не удалось загрузить закрытия.");
    }

    setBlocks(result.blocks || []);
  };

  const loadBookings = async (telegramInitData: string) => {
    const response = await fetch("/api/admin/bookings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ initData: telegramInitData }),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.error || "Не удалось загрузить бронирования.");
    }

    setBookings(result.bookings || []);
  };

  const loadLogs = async (telegramInitData: string) => {
    setLogsLoading(true);

    try {
      const response = await fetch("/api/admin/logs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ initData: telegramInitData }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось загрузить журнал действий."
        );
      }

      setLogs(result.logs || []);
      setMaintenance(result.maintenance ?? null);
    } finally {
      setLogsLoading(false);
    }
  };

  const loadBoundUnits = async (telegramInitData: string) => {
    setMembersLoading(true);

    try {
      const response = await fetch("/api/admin/unit-members", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ initData: telegramInitData }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось загрузить привязанные помещения."
        );
      }

      const units: BoundUnit[] = result.units || [];
      setBoundUnits(units);

      if (
        selectedUnitId &&
        !units.some((unit) => String(unit.id) === selectedUnitId)
      ) {
        setSelectedUnitId("");
      }
    } finally {
      setMembersLoading(false);
    }
  };

  const unbindMember = async (member: UnitMember) => {
    const platformName =
      member.platform === "telegram" ? "Telegram" : "MAX";

    const confirmed = window.confirm(
      `Отвязать аккаунт ${member.user_name} (${platformName}) от помещения?`
    );

    if (!confirmed) return;

    const requestId = `${member.platform}-${member.id}`;

    try {
      setError("");
      setSuccess("");
      setUnbindingId(requestId);

      const response = await fetch("/api/admin/unit-members", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          action: "unbind",
          platform: member.platform,
          membershipId: member.id,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Не удалось отвязать аккаунт.");
      }

      await loadBoundUnits(initData);
      await loadLogs(initData);

      setSuccess(
        `Аккаунт ${member.user_name} (${platformName}) успешно отвязан.`
      );
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error
          ? err.message
          : "Ошибка при отвязке аккаунта."
      );
    } finally {
      setUnbindingId(null);
    }
  };

  const loadAccessSettings = async (telegramInitData: string) => {
    setAccessSettingsLoading(true);

    try {
      const response = await fetch("/api/admin/access-settings", {
        method: "GET",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-init-data": telegramInitData,
        },
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось загрузить настройки доступа."
        );
      }

      const settings = result.settings as AccessSettings;

      setAccessCode(settings.access_code ?? "");
      setAccessInstruction(settings.instruction ?? "");
      setAccessUpdatedAt(settings.updated_at ?? "");
      setAccessSettingsLoaded(true);
    } catch (err) {
      console.error("Ошибка загрузки настроек доступа:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Не удалось загрузить настройки доступа."
      );
    } finally {
      setAccessSettingsLoading(false);
    }
  };

  const saveAccessSettings = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (!/^\d{4}$/.test(accessCode)) {
      setError("Код доступа должен состоять ровно из четырёх цифр.");
      return;
    }

    if (accessInstruction.length > 5000) {
      setError("Инструкция не должна превышать 5000 символов.");
      return;
    }

    try {
      setAccessSettingsSaving(true);

      const response = await fetch("/api/admin/access-settings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          accessCode,
          instruction: accessInstruction,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось сохранить настройки доступа."
        );
      }

      const settings = result.settings as AccessSettings;

      setAccessCode(settings.access_code ?? "");
      setAccessInstruction(settings.instruction ?? "");
      setAccessUpdatedAt(settings.updated_at ?? "");

      setSuccess("Код доступа и инструкция успешно сохранены.");
    } catch (err) {
      console.error("Ошибка сохранения настроек доступа:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Ошибка при сохранении настроек доступа."
      );
    } finally {
      setAccessSettingsSaving(false);
    }
  };

  const refreshLogs = async () => {
    try {
      setError("");
      await loadLogs(initData);
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error
          ? err.message
          : "Не удалось обновить журнал действий."
      );
    }
  };

  useEffect(() => {
    let cancelled = false;

    const waitForTelegramInitData = async (): Promise<string> => {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (cancelled) return "";

        const telegramInitData = window.Telegram?.WebApp?.initData;

        if (telegramInitData) return telegramInitData;

        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      return "";
    };

    const loadData = async () => {
      try {
        const telegramInitData = await waitForTelegramInitData();

        if (cancelled) return;

        if (!telegramInitData) {
          setError(
            "Не удалось получить данные Telegram. Закройте панель и откройте её заново через бота."
          );
          return;
        }

        const webApp = window.Telegram?.WebApp;

        webApp?.ready();
        webApp?.expand();

        setInitData(telegramInitData);

        const response = await fetch("/api/admin/bookings", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ initData: telegramInitData }),
        });

        const result = await response.json();

        if (cancelled) return;

        if (!response.ok || !result.success) {
          setError(result.error || "Не удалось загрузить бронирования.");
          return;
        }

        setIsAdmin(true);
        setBookings(result.bookings || []);

        await loadBlocks(telegramInitData);
        await loadLogs(telegramInitData);
        await loadAccessSettings(telegramInitData);
        await loadBoundUnits(telegramInitData);
      } catch (err) {
        console.error("Ошибка загрузки панели администратора:", err);

        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Ошибка при загрузке панели администратора."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadData();

    return () => {
      cancelled = true;
    };
  }, []);

  const cancelBooking = async (bookingId: number) => {
    const confirmed = window.confirm(
      "Вы действительно хотите отменить это бронирование?"
    );

    if (!confirmed) return;

    try {
      setError("");
      setSuccess("");
      setCancellingId(bookingId);

      const response = await fetch("/api/admin/bookings/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          bookingId,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Не удалось отменить бронирование.");
      }

      setBookings((previous) =>
        previous.map((booking) =>
          booking.id === bookingId
            ? {
                ...booking,
                status: "cancelled",
                cancelled_at: new Date().toISOString(),
              }
            : booking
        )
      );

      await loadLogs(initData);

      setSuccess("Бронирование успешно отменено.");
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error
          ? err.message
          : "Ошибка при отмене бронирования."
      );
    } finally {
      setCancellingId(null);
    }
  };

  const createBlock = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      setError("");
      setSuccess("");

      if (!bookingDate || !startTime || !endTime) {
        setError("Заполните дату и время закрытия.");
        return;
      }

      if (startTime >= endTime) {
        setError("Время окончания должно быть позже времени начала.");
        return;
      }

      setBlocking(true);

      const response = await fetch("/api/admin/blocks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          gazeboNumber: Number(gazeboNumber),
          bookingDate,
          startTime,
          endTime,
          reason,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Не удалось закрыть беседку.");
      }

      await loadBlocks(initData);
      await loadLogs(initData);

      setSuccess(
        `Беседка №${gazeboNumber} закрыта ${formatDate(
          bookingDate
        )} с ${startTime} до ${endTime}.`
      );

      setReason("");
      setStartTime("10:00");
      setEndTime("11:00");
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error
          ? err.message
          : "Ошибка при закрытии беседки."
      );
    } finally {
      setBlocking(false);
    }
  };

  const removeBlock = async (blockId: number) => {
    const confirmed = window.confirm(
      "Вы действительно хотите снять это закрытие? После снятия жильцы снова смогут бронировать это время."
    );

    if (!confirmed) return;

    try {
      setError("");
      setSuccess("");
      setRemovingBlockId(blockId);

      const response = await fetch("/api/admin/blocks", {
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
        throw new Error(result.error || "Не удалось снять закрытие.");
      }

      setBlocks((previous) =>
        previous.filter((block) => block.id !== blockId)
      );

      await loadLogs(initData);

      setSuccess(
        "Закрытие успешно снято. Время снова доступно для бронирования."
      );
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error
          ? err.message
          : "Ошибка при снятии закрытия."
      );
    } finally {
      setRemovingBlockId(null);
    }
  };

  const getUnitLabel = (units: Booking["units"]) => {
    const unit = Array.isArray(units) ? units[0] : units;

    if (!unit) return "Помещение не найдено";

    const letter = unit.unit_letter ? ` ${unit.unit_letter}` : "";

    return unit.unit_type === "flat"
      ? `Квартира №${unit.unit_number}${letter}`
      : `Апартамент №${unit.unit_number}${letter}`;
  };

  const getLogUnitLabel = (log: LogEntry) => {
    if (log.unit_type && log.unit_number !== null) {
      const letter = log.unit_letter ? ` ${log.unit_letter}` : "";

      return log.unit_type === "flat"
        ? `Квартира №${log.unit_number}${letter}`
        : `Апартамент №${log.unit_number}${letter}`;
    }

    return "Помещение не указано";
  };

  const getBoundUnitLabel = (unit: BoundUnit) => {
    const letter = unit.unit_letter ? ` ${unit.unit_letter}` : "";

    return unit.unit_type === "flat"
      ? `Квартира №${unit.unit_number}${letter}`
      : `Апартамент №${unit.unit_number}${letter}`;
  };

  const actionLabels: Record<string, string> = {
    booking_created: "Создано бронирование",
    booking_cancelled: "Бронирование отменено",
    block_created: "Беседка закрыта",
    block_removed: "Закрытие беседки снято",
    unit_binding_created: "Аккаунт привязан к помещению",
    unit_binding_requested: "Запрошена привязка второго аккаунта",
    unit_unbound: "Аккаунт отвязан от помещения",
    unit_member_approved: "Подтверждён второй жилец",
    unit_member_request_rejected: "Заявка второго жильца отклонена",
    unit_member_removed: "Аккаунт жильца удалён",
  };

  const getActionLabel = (action: string) =>
    actionLabels[action] || "Другое действие";

  const getActorLabel = (actorType: string) => {
    if (actorType === "admin") return "Администратор";
    if (actorType === "resident") return "Жилец";
    return "Система";
  };

  const getLogDescription = (log: LogEntry) => {
    const details = log.details || {};
    const unit = getLogUnitLabel(log);

    const removedName =
      typeof details.removedUserName === "string"
        ? details.removedUserName
        : typeof details.removedFirstName === "string"
          ? details.removedFirstName
          : "";

    switch (log.action) {
      case "booking_created":
        return `${log.booked_by_name || log.actor_name || "Жилец"} забронировал беседку №${log.gazebo_number ?? "?"} для помещения ${unit}.`;

      case "booking_cancelled":
        return `Бронирование беседки №${log.gazebo_number ?? "?"} для помещения ${unit} отменил: ${log.cancelled_by_name || log.actor_name || "неизвестно"}.`;

      case "block_created":
        return "Администратор закрыл беседку.";

      case "block_removed":
        return "Администратор снял закрытие беседки.";

      case "unit_binding_created":
        return `Аккаунт жильца привязан к помещению: ${unit}.`;

      case "unit_binding_requested":
        return `Для помещения ${unit} запрошена привязка второго аккаунта.`;

      case "unit_unbound":
        return log.actor_type === "admin"
          ? `Администратор отвязал аккаунт ${removedName || "жильца"} от помещения ${unit}.`
          : `Жилец отвязал свой аккаунт от помещения ${unit}.`;

      case "unit_member_approved":
        return `Заявка на добавление второго жильца в помещение ${unit} подтверждена.`;

      case "unit_member_request_rejected":
        return `Заявка на добавление второго жильца в помещение ${unit} отклонена.`;

      case "unit_member_removed":
        return removedName
          ? `${removedName}: аккаунт удалён из помещения ${unit}.`
          : `Аккаунт другого жильца удалён из помещения ${unit}.`;

      default:
        return "Зафиксировано действие в системе.";
    }
  };

  const formatDate = (date: string) =>
    new Date(`${date}T12:00:00`).toLocaleDateString("ru-RU");

  const formatTime = (time: string) => time.slice(0, 5);

  const formatLogDateTime = (date: string) =>
    new Date(date).toLocaleString("ru-RU", {
      timeZone: "Europe/Moscow",
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const selectedUnit = boundUnits.find(
    (unit) => String(unit.id) === selectedUnitId
  );

  const filteredLogs = logs.filter((log) => {
    const matchesAction =
      logActionFilter === "all" || log.action === logActionFilter;

    const matchesActor =
      logActorFilter === "all" || log.actor_type === logActorFilter;

    const searchText = [
      getActionLabel(log.action),
      getLogDescription(log),
      getActorLabel(log.actor_type),
      log.actor_name || "",
      log.booked_by_name || "",
      log.cancelled_by_name || "",
      getLogUnitLabel(log),
      log.gazebo_number ? `Беседка №${log.gazebo_number}` : "",
      log.booking_id ? `Бронь ${log.booking_id}` : "",
      log.block_id ? `Закрытие ${log.block_id}` : "",
      log.reason || "",
      log.booking_date || "",
      JSON.stringify(log.details || {}),
    ]
      .join(" ")
      .toLowerCase();

    return (
      matchesAction &&
      matchesActor &&
      searchText.includes(logSearch.toLowerCase().trim())
    );
  });

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-100 p-5 text-center">
        <p className="mt-10 text-slate-700">
          Загружаем панель администратора...
        </p>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="min-h-screen bg-slate-100 p-5">
        <div className="mx-auto mt-10 max-w-md rounded-2xl bg-white p-6 text-center shadow">
          <h1 className="mb-3 text-xl font-bold text-slate-900">
            Доступ запрещён
          </h1>

          <p className="text-sm text-red-700">
            {error || "У вас нет прав администратора."}
          </p>

          <a href="/" className="mt-5 inline-block text-blue-700">
            Вернуться на главную
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-6">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Панель администратора
            </h1>

            <p className="mt-1 text-sm text-slate-700">
              Всего бронирований: {bookings.length}
            </p>
          </div>

          <a
            href="/"
            className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow"
          >
            На главную
          </a>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-red-100 p-4 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {success && (
          <div className="mb-4 rounded-xl bg-green-100 p-4 text-sm font-medium text-green-800">
            {success}
          </div>
        )}

        <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ["management", "Управление"],
            ["members", "Привязанные помещения"],
            ["logs", `Журнал (${logs.length})`],
            ["access", "Доступ"],
          ].map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() =>
                setActiveTab(
                  tab as "management" | "members" | "logs" | "access"
                )
              }
              className={`rounded-xl px-2 py-3 text-sm font-bold ${
                activeTab === tab
                  ? "bg-blue-800 text-white"
                  : "bg-white text-slate-800 shadow"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {activeTab === "management" && (
          <>
            <section className="mb-7 rounded-2xl bg-white p-5 shadow-sm">
              <h2 className="mb-4 text-xl font-bold text-slate-900">
                Закрыть беседку
              </h2>

              <form onSubmit={createBlock} className="space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-semibold text-slate-800">
                    Номер беседки
                  </label>

                  <select
                    value={gazeboNumber}
                    onChange={(e) => setGazeboNumber(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900"
                  >
                    <option value="1">Беседка №1</option>
                    <option value="2">Беседка №2</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-semibold text-slate-800">
                    Дата закрытия
                  </label>

                  <input
                    type="date"
                    value={bookingDate}
                    onChange={(e) => setBookingDate(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-300 p-3 text-slate-900"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-slate-800">
                      Время начала
                    </label>

                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-300 p-3 text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-semibold text-slate-800">
                      Время окончания
                    </label>

                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-300 p-3 text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-semibold text-slate-800">
                    Причина закрытия
                  </label>

                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Например: ремонт, обслуживание"
                    maxLength={200}
                    className="w-full rounded-xl border border-slate-300 p-3 text-slate-900 placeholder:text-slate-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={blocking}
                  className="w-full rounded-xl bg-amber-700 py-3 font-bold text-white active:bg-amber-800 disabled:opacity-50"
                >
                  {blocking ? "Закрываем беседку..." : "Закрыть беседку"}
                </button>
              </form>
            </section>

            <section className="mb-8">
              <h2 className="mb-4 text-xl font-bold text-slate-900">
                Закрытия беседок
              </h2>

              {blocks.length === 0 ? (
                <div className="rounded-2xl bg-white p-6 text-center text-slate-700 shadow">
                  Сейчас нет действующих закрытий.
                </div>
              ) : (
                <div className="space-y-3">
                  {blocks.map((block) => (
                    <div
                      key={block.id}
                      className="rounded-2xl border border-slate-300 bg-slate-200 p-4"
                    >
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <span className="font-bold text-slate-900">
                          Беседка №{block.gazebo_number}
                        </span>

                        <span className="rounded-full bg-slate-700 px-3 py-1 text-xs font-bold text-white">
                          Закрыта
                        </span>
                      </div>

                      <div className="space-y-1 text-sm text-slate-800">
                        <p>
                          <strong>Дата:</strong>{" "}
                          {formatDate(block.booking_date)}
                        </p>

                        <p>
                          <strong>Время:</strong>{" "}
                          {formatTime(block.start_time)}–
                          {formatTime(block.end_time)}
                        </p>

                        <p>
                          <strong>Причина:</strong>{" "}
                          {block.reason || "Не указана"}
                        </p>

                        <p>
                          <strong>Номер закрытия:</strong> {block.id}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeBlock(block.id)}
                        disabled={removingBlockId !== null}
                        className="mt-4 w-full rounded-xl bg-red-700 py-3 font-bold text-white active:bg-red-800 disabled:opacity-50"
                      >
                        {removingBlockId === block.id
                          ? "Снимаем закрытие..."
                          : "Снять закрытие"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <h2 className="mb-4 text-xl font-bold text-slate-900">
              Бронирования
            </h2>

            {bookings.length === 0 ? (
              <div className="rounded-2xl bg-white p-6 text-center text-slate-700 shadow">
                Бронирований пока нет.
              </div>
            ) : (
              <div className="space-y-3">
                {bookings.map((booking) => (
                  <div
                    key={booking.id}
                    className="rounded-2xl bg-white p-4 shadow-sm"
                  >
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <span className="font-bold text-slate-900">
                        Беседка №{booking.gazebo_number}
                      </span>

                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          booking.status === "active"
                            ? "bg-green-100 text-green-800"
                            : "bg-slate-200 text-slate-800"
                        }`}
                      >
                        {booking.status === "active" ? "Активна" : "Отменена"}
                      </span>
                    </div>

                    <div className="space-y-1 text-sm text-slate-800">
                      <p>
                        <strong>Помещение:</strong>{" "}
                        {getUnitLabel(booking.units)}
                      </p>

                      <p>
                        <strong>Дата:</strong>{" "}
                        {formatDate(booking.booking_date)}
                      </p>

                      <p>
                        <strong>Время:</strong>{" "}
                        {formatTime(booking.start_time)}–
                        {formatTime(booking.end_time)}
                      </p>

                      <p>
                        <strong>Номер брони:</strong> {booking.id}
                      </p>
                    </div>

                    {booking.status === "active" && (
                      <button
                        type="button"
                        onClick={() => cancelBooking(booking.id)}
                        disabled={cancellingId !== null}
                        className="mt-4 w-full rounded-xl bg-red-700 py-3 font-bold text-white active:bg-red-800 disabled:opacity-50"
                      >
                        {cancellingId === booking.id
                          ? "Отменяем..."
                          : "Отменить бронь"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === "members" && (
          <section className="rounded-2xl bg-white p-5 shadow-sm">
            <div className="mb-4">
              <h2 className="text-xl font-bold text-slate-900">
                Привязанные помещения
              </h2>

              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                Выберите помещение, чтобы посмотреть привязанные аккаунты
                Telegram и MAX. Можно отвязать каждый аккаунт отдельно.
              </p>
            </div>

            {membersLoading ? (
              <div className="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-600">
                Загружаем привязки...
              </div>
            ) : boundUnits.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-600">
                Сейчас нет привязанных помещений.
              </div>
            ) : (
              <>
                <label
                  htmlFor="bound-unit"
                  className="mb-2 block text-sm font-semibold text-slate-800"
                >
                  Выберите помещение
                </label>

                <select
                  id="bound-unit"
                  value={selectedUnitId}
                  onChange={(e) => setSelectedUnitId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900"
                >
                  <option value="">Выберите помещение из списка</option>

                  {boundUnits.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {getBoundUnitLabel(unit)} — аккаунтов:{" "}
                      {unit.members.length}
                    </option>
                  ))}
                </select>

                {selectedUnit && (
                  <div className="mt-5">
                    <div className="mb-3 rounded-xl bg-blue-50 p-4">
                      <h3 className="font-bold text-blue-950">
                        {getBoundUnitLabel(selectedUnit)}
                      </h3>

                      <p className="mt-1 text-sm text-blue-800">
                        Привязанных аккаунтов: {selectedUnit.members.length}
                      </p>
                    </div>

                    <div className="space-y-3">
                      {selectedUnit.members.map((member) => {
                        const requestId = `${member.platform}-${member.id}`;

                        return (
                          <div
                            key={requestId}
                            className="rounded-xl border border-slate-200 p-4"
                          >
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                {member.user_name}
                              </span>

                              <span
                                className={`rounded-full px-3 py-1 text-xs font-bold ${
                                  member.status === "active"
                                    ? "bg-green-100 text-green-800"
                                    : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {member.status === "active"
                                  ? "Активен"
                                  : member.status === "pending"
                                    ? "Ожидает подтверждения"
                                    : member.status}
                              </span>
                            </div>

                            <div className="space-y-1 text-sm text-slate-700">
                              <p>
                                <strong>Платформа:</strong>{" "}
                                {member.platform === "telegram"
                                  ? "Telegram"
                                  : "MAX"}
                              </p>

                              {member.username && (
                                <p>
                                  <strong>Логин:</strong> @{member.username}
                                </p>
                              )}

                              {member.created_at && (
                                <p>
                                  <strong>Дата привязки:</strong>{" "}
                                  {formatLogDateTime(member.created_at)}
                                </p>
                              )}

                              <p>
                                <strong>Номер записи:</strong> {member.id}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => unbindMember(member)}
                              disabled={unbindingId !== null}
                              className="mt-4 w-full rounded-xl bg-red-700 py-3 font-bold text-white active:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {unbindingId === requestId
                                ? "Отвязываем..."
                                : "Отвязать этот аккаунт"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {activeTab === "access" && (
          <section className="rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="mb-2 text-xl font-bold text-slate-900">
              Настройки доступа
            </h2>

            <p className="mb-5 text-sm leading-relaxed text-slate-600">
              Здесь можно изменить общий код доступа и инструкцию для обеих
              беседок. После сохранения новые бронирования будут использовать
              обновлённые настройки.
            </p>

            {accessSettingsLoading ? (
              <div className="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-600">
                Загружаем настройки доступа...
              </div>
            ) : !accessSettingsLoaded ? (
              <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
                Не удалось загрузить настройки. Попробуйте обновить страницу.
              </div>
            ) : (
              <form onSubmit={saveAccessSettings} className="space-y-5">
                <div>
                  <label
                    htmlFor="access-code"
                    className="mb-2 block text-sm font-semibold text-slate-800"
                  >
                    Общий код доступа
                  </label>

                  <input
                    id="access-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="[0-9]{4}"
                    maxLength={4}
                    minLength={4}
                    required
                    value={accessCode}
                    onChange={(e) =>
                      setAccessCode(
                        e.target.value.replace(/\D/g, "").slice(0, 4)
                      )
                    }
                    placeholder="Например: 0123"
                    className="w-full rounded-xl border border-slate-300 p-3 text-lg font-bold tracking-[0.3em] text-slate-900 placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400"
                  />

                  <p className="mt-2 text-xs text-slate-500">
                    Введите ровно четыре цифры. Код может начинаться с нуля.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="access-instruction"
                    className="mb-2 block text-sm font-semibold text-slate-800"
                  >
                    Инструкция для жильцов
                  </label>

                  <textarea
                    id="access-instruction"
                    value={accessInstruction}
                    onChange={(e) =>
                      setAccessInstruction(e.target.value.slice(0, 5000))
                    }
                    rows={8}
                    maxLength={5000}
                    placeholder="Напишите здесь инструкцию по получению доступа к беседке..."
                    className="w-full resize-y rounded-xl border border-slate-300 p-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400"
                  />

                  <p className="mt-1 text-right text-xs text-slate-500">
                    {accessInstruction.length} / 5000 символов
                  </p>
                </div>

                <div className="rounded-xl bg-blue-50 p-4 text-sm leading-relaxed text-blue-900">
                  <strong>Важно:</strong> новый код и инструкция будут
                  использоваться для новых уведомлений о бронировании.
                  Сообщения, которые уже были отправлены жильцам, автоматически
                  не изменятся.
                </div>

                <button
                  type="submit"
                  disabled={
                    accessSettingsSaving ||
                    accessSettingsLoading ||
                    !/^\d{4}$/.test(accessCode)
                  }
                  className="w-full rounded-xl bg-blue-800 py-3 font-bold text-white active:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {accessSettingsSaving
                    ? "Сохраняем настройки..."
                    : "Сохранить настройки"}
                </button>

                {accessUpdatedAt && (
                  <p className="text-center text-xs text-slate-500">
                    Последнее сохранение:{" "}
                    {formatLogDateTime(accessUpdatedAt)}
                  </p>
                )}
              </form>
            )}
          </section>
        )}

        {activeTab === "logs" && (
          <section>
            {/* Статистика автоматической очистки */}
            <div className="mb-4 rounded-2xl bg-white p-5 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">
                  Автоматическая очистка базы данных
                </h2>

                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    maintenance?.success === true
                      ? "bg-green-100 text-green-800"
                      : maintenance?.success === false
                        ? "bg-red-100 text-red-800"
                        : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {maintenance?.success === true
                    ? "Завершена успешно"
                    : maintenance?.success === false
                      ? "Ошибка выполнения"
                      : maintenance?.last_started_at
                        ? "Выполняется"
                        : "Ожидает первого запуска"}
                </span>
              </div>

              <p className="mb-4 text-sm leading-relaxed text-slate-600">
                База данных автоматически очищается каждый день в 04:00
                по московскому времени. Удаляются только старые записи
                согласно установленным срокам хранения.
              </p>

              {!maintenance?.last_started_at ? (
                <div className="rounded-xl bg-blue-50 p-4 text-sm leading-relaxed text-blue-900">
                  Автоматическая очистка ещё не запускалась. Результаты
                  появятся здесь после первого выполнения.
                </div>
              ) : (
                <>
                  <div className="mb-4 space-y-2 text-sm text-slate-700">
                    <p>
                      <strong>Последний запуск:</strong>{" "}
                      {formatLogDateTime(maintenance.last_started_at)}
                    </p>

                    {maintenance.last_finished_at && (
                      <p>
                        <strong>Завершена:</strong>{" "}
                        {formatLogDateTime(maintenance.last_finished_at)}
                      </p>
                    )}
                  </div>

                  {maintenance.success === true && (
                    <div className="space-y-3">
                      <h3 className="font-bold text-slate-900">
                        Результат последней очистки
                      </h3>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded-xl bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">
                            Удалено старых логов
                          </p>
                          <p className="mt-1 text-2xl font-bold text-slate-900">
                            {maintenance.deleted_logs}
                          </p>
                        </div>

                        <div className="rounded-xl bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">
                            Удалено завершённых бронирований
                          </p>
                          <p className="mt-1 text-2xl font-bold text-slate-900">
                            {maintenance.deleted_completed_bookings}
                          </p>
                        </div>

                        <div className="rounded-xl bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">
                            Удалено отменённых бронирований
                          </p>
                          <p className="mt-1 text-2xl font-bold text-slate-900">
                            {maintenance.deleted_cancelled_bookings}
                          </p>
                        </div>

                        <div className="rounded-xl bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">
                            Удалено старых закрытий беседок
                          </p>
                          <p className="mt-1 text-2xl font-bold text-slate-900">
                            {maintenance.deleted_blocks}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-xl bg-green-50 p-3 text-sm leading-relaxed text-green-900">
                        Очистка прошла успешно. Помещения, привязки
                        пользователей, аккаунты и будущие бронирования
                        не затрагиваются.
                      </div>
                    </div>
                  )}

                  {maintenance.success === false && (
                    <div className="rounded-xl bg-red-50 p-4 text-sm leading-relaxed text-red-900">
                      <p className="font-bold">При очистке произошла ошибка.</p>
                      <p className="mt-2 break-words">
                        {maintenance.last_error || "Причина не указана."}
                      </p>
                      <p className="mt-2">
                        Удаления, выполненные в рамках неудачной операции,
                        должны быть отменены транзакцией.
                      </p>
                    </div>
                  )}

                  {maintenance.success === null && (
                    <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                      Выполнение началось, но результат ещё не записан.
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Журнал событий */}
            <div className="mb-4 rounded-2xl bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    История событий
                  </h2>

                  <p className="mt-1 text-sm text-slate-600">
                    Всего событий: {logs.length}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={refreshLogs}
                  disabled={logsLoading}
                  className="rounded-xl bg-blue-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                >
                  {logsLoading ? "Загрузка..." : "Обновить"}
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-sm font-semibold text-slate-800">
                    Поиск по журналу
                  </label>

                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Например: квартира 89, Татьяна, беседка 1..."
                    className="w-full rounded-xl border border-slate-300 p-3 text-slate-900 placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-sm font-semibold text-slate-800">
                    Фильтр по событию
                  </label>

                  <select
                    value={logActionFilter}
                    onChange={(e) => setLogActionFilter(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900"
                  >
                    <option value="all">Все события</option>
                    <option value="booking_created">
                      Создание бронирования
                    </option>
                    <option value="booking_cancelled">
                      Отмена бронирования
                    </option>
                    <option value="block_created">Закрытие беседки</option>
                    <option value="block_removed">
                      Снятие закрытия беседки
                    </option>
                    <option value="unit_binding_created">
                      Привязка аккаунта
                    </option>
                    <option value="unit_binding_requested">
                      Запрос второго аккаунта
                    </option>
                    <option value="unit_unbound">Отвязка аккаунта</option>
                    <option value="unit_member_approved">
                      Подтверждение второго жильца
                    </option>
                    <option value="unit_member_request_rejected">
                      Отклонение заявки
                    </option>
                    <option value="unit_member_removed">
                      Удаление аккаунта жильца
                    </option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-semibold text-slate-800">
                    Кто выполнил действие
                  </label>

                  <select
                    value={logActorFilter}
                    onChange={(e) => setLogActorFilter(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900"
                  >
                    <option value="all">Все участники</option>
                    <option value="resident">Жильцы</option>
                    <option value="admin">Администраторы</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-bold text-slate-900">
                Найдено событий: {filteredLogs.length}
              </h3>
            </div>

            {logsLoading ? (
              <div className="rounded-2xl bg-white p-6 text-center text-slate-700 shadow">
                Загружаем журнал действий...
              </div>
            ) : filteredLogs.length === 0 ? (
              <div className="rounded-2xl bg-white p-6 text-center text-slate-700 shadow">
                Событий по выбранным условиям нет.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          log.actor_type === "admin"
                            ? "bg-purple-100 text-purple-800"
                            : "bg-blue-100 text-blue-800"
                        }`}
                      >
                        {getActorLabel(log.actor_type)}
                      </span>

                      <span className="text-xs text-slate-500">
                        {formatLogDateTime(log.created_at)}
                      </span>
                    </div>

                    <h3 className="mb-2 text-base font-bold text-slate-900">
                      {getActionLabel(log.action)}
                    </h3>

                    <p className="mb-3 rounded-xl bg-slate-50 p-3 text-sm leading-relaxed text-slate-800">
                      {getLogDescription(log)}
                    </p>

                    <div className="space-y-1 text-sm text-slate-700">
                      {log.actor_name && (
                        <p>
                          <strong>Кто выполнил действие:</strong>{" "}
                          {log.actor_name}
                        </p>
                      )}

                      {log.action === "booking_created" &&
                        log.booked_by_name && (
                          <p>
                            <strong>Кто забронировал:</strong>{" "}
                            {log.booked_by_name}
                          </p>
                        )}

                      {log.action === "booking_cancelled" && (
                        <>
                          {log.booked_by_name && (
                            <p>
                              <strong>Кто забронировал:</strong>{" "}
                              {log.booked_by_name}
                            </p>
                          )}

                          {log.cancelled_by_name && (
                            <p>
                              <strong>Кто отменил:</strong>{" "}
                              {log.cancelled_by_name}
                            </p>
                          )}
                        </>
                      )}

                      <p>
                        <strong>Помещение:</strong>{" "}
                        {getLogUnitLabel(log)}
                      </p>

                      {log.gazebo_number !== null && (
                        <p>
                          <strong>Беседка:</strong> №{log.gazebo_number}
                        </p>
                      )}

                      {log.booking_date && (
                        <p>
                          <strong>Дата бронирования:</strong>{" "}
                          {formatDate(log.booking_date)}
                        </p>
                      )}

                      {log.start_time && log.end_time && (
                        <p>
                          <strong>Время:</strong>{" "}
                          {formatTime(log.start_time)}–
                          {formatTime(log.end_time)}
                        </p>
                      )}

                      {log.booking_id !== null && (
                        <p>
                          <strong>Номер бронирования:</strong>{" "}
                          {log.booking_id}
                        </p>
                      )}

                      {log.block_id !== null && (
                        <p>
                          <strong>Номер закрытия:</strong> {log.block_id}
                        </p>
                      )}

                      {log.reason && (
                        <p>
                          <strong>Причина:</strong> {log.reason}
                        </p>
                      )}
                    </div>

                    <div className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-400">
                      Номер записи: {log.id}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
