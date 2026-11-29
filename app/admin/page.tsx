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
      }
    | {
        unit_type: string;
        unit_number: number;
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
  const [initData, setInitData] = useState("");

  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [removingBlockId, setRemovingBlockId] = useState<number | null>(null);
  const [blocking, setBlocking] = useState(false);

  const [gazeboNumber, setGazeboNumber] = useState("1");
  const [bookingDate, setBookingDate] = useState("");
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [reason, setReason] = useState("");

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

  useEffect(() => {
    const loadData = async () => {
      try {
        const webApp = window.Telegram?.WebApp;
        const telegramInitData = webApp?.initData;

        if (!telegramInitData) {
          setError("Откройте панель администратора через Telegram.");
          setLoading(false);
          return;
        }

        webApp.ready();
        webApp.expand();

        setInitData(telegramInitData);

        const response = await fetch("/api/admin/bookings", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ initData: telegramInitData }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          setError(result.error || "Не удалось загрузить бронирования.");
          setLoading(false);
          return;
        }

        setIsAdmin(true);
        setBookings(result.bookings || []);

        await loadBlocks(telegramInitData);
      } catch (err) {
        console.error(err);
        setError(
          err instanceof Error
            ? err.message
            : "Ошибка при загрузке панели администратора."
        );
      } finally {
        setLoading(false);
      }
    };

    loadData();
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

      setSuccess("Закрытие успешно снято. Время снова доступно для бронирования.");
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

    return unit.unit_type === "flat"
      ? `Кв. ${unit.unit_number}`
      : `Ап. ${unit.unit_number}`;
  };

  const formatDate = (date: string) => {
    return new Date(`${date}T12:00:00`).toLocaleDateString("ru-RU");
  };

  const formatTime = (time: string) => time.slice(0, 5);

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
              Всего записей: {bookings.length}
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

        {/* Форма закрытия беседки */}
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

            <div className="grid grid-cols-1 gap-4 sm:gap-3">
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

        {/* Список закрытий */}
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

        {/* Список бронирований */}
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
      </div>
    </main>
  );
}