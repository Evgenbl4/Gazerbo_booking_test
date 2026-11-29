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
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [initData, setInitData] = useState("");
  const [cancellingId, setCancellingId] = useState<number | null>(null);

  useEffect(() => {
    const loadBookings = async () => {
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
      } catch (err) {
        console.error(err);
        setError("Ошибка при загрузке бронирований.");
      } finally {
        setLoading(false);
      }
    };

    loadBookings();
  }, []);

  const cancelBooking = async (bookingId: number) => {
    const confirmed = window.confirm(
      "Вы действительно хотите отменить это бронирование?"
    );

    if (!confirmed) return;

    try {
      setError("");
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
        <p className="mt-10 text-slate-600">
          Загружаем бронирования...
        </p>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="min-h-screen bg-slate-100 p-5">
        <div className="mx-auto mt-10 max-w-md rounded-2xl bg-white p-6 text-center shadow">
          <h1 className="mb-3 text-xl font-bold">
            Доступ запрещён
          </h1>

          <p className="text-sm text-red-600">
            {error || "У вас нет прав администратора."}
          </p>

          <a href="/" className="mt-5 inline-block text-blue-600">
            Вернуться на главную
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-6">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Панель администратора
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              Всего записей: {bookings.length}
            </p>
          </div>

          <a
            href="/"
            className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow"
          >
            На главную
          </a>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-red-100 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {bookings.length === 0 ? (
          <div className="rounded-2xl bg-white p-6 text-center text-slate-500 shadow">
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
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      booking.status === "active"
                        ? "bg-green-100 text-green-700"
                        : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {booking.status === "active"
                      ? "Активна"
                      : "Отменена"}
                  </span>
                </div>

                <div className="space-y-1 text-sm text-slate-600">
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
                    className="mt-4 w-full rounded-xl bg-red-600 py-3 font-semibold text-white active:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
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