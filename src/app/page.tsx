"use client";

import { useState, useEffect } from "react";
import { format } from "date-fns";
import { ru } from "date-fns/locale";

// ... (previous code remains unchanged)

export default function Home() {
  // ... (previous code remains unchanged)
  
  const [bookingToCancel, setBookingToCancel] = useState<Booking | null>(null);
  const [cancelSource, setCancelSource] = useState<CancelSource>("calendar");
  const [forceActiveMembership, setForceActiveMembership] = useState(false);

  // ... (previous code remains unchanged)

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
          {/* ... (previous code remains unchanged) */}

          {/* Календарь только при активной привязке */}
          {!membershipLoading &&
            !membershipError &&
            (membership?.status === "active" || forceActiveMembership) && (
              <>
                <div className="mb-5 rounded-2xl border border-green-300 bg-green-50 p-4">
                  <p className="font-bold text-green-950">
                    🏠 Вы закреплены за {unitName} №
                    {membership.unitNumber}
                    {membership.unitLetter || ""}
                  </p>
                </div>

                {/* Мои активные бронирования */}
                <section className="mb-7 rounded-2xl border border-green-300 bg-green-50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-green-950">
                      📋 Мои активные брони
                    </h2>

                    <span className="rounded-full bg-green-800 px-3 py-1 text-xs font-bold text-white">
                      {myActiveBookings.length}
                    </span>
                  </div>

                  {loading ? (
                    <p className="mt-3 text-sm text-green-900">
                      Загружаем ваши бронирования...
                    </p>
                  ) : myActiveBookings.length === 0 ? (
                    <div className="mt-3 rounded-xl bg-white p-4 text-center">
                      <p className="text-2xl">📅</p>
                      <p className="mt-2 text-sm font-medium text-slate-700">
                        У вас пока нет активных бронирований.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {myActiveBookings.map((booking) => {
                        const isAwaitingCancel =
                          bookingToCancel?.id === booking.id &&
                          cancelSource === "list";

                        const isCancelling =
                          cancellingBookingId === booking.id;

                        const bookingAccess =
                          getAccessBooking(booking.id);

                        return (
                          <div
                            key={booking.id}
                            className="rounded-xl border border-green-200 bg-white p-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900">
                                  {formatBookingDate(booking.booking_date)}
                                </p>

                                <p className="mt-1 text-sm font-semibold text-slate-800">
                                  {booking.start_time.slice(0, 5)}–
                                  {booking.end_time.slice(0, 5)}
                                </p>

                                <p className="mt-1 text-sm text-green-800">
                                  Беседка №{booking.gazebo_number}
                                </p>
                              </div>

                              <button
                                type="button"
                                disabled={cancellingBookingId !== null}
                                onClick={() => {
                                  if (isAwaitingCancel) {
                                    setBookingToCancel(null);
                                  } else {
                                    openCancelConfirmation(
                                      booking,
                                      "list"
                                    );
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

                            {/* Код доступа и инструкция для этой брони */}
                            {bookingAccess &&
                              accessInfo?.available &&
                              accessInfo.accessCode && (
                                <div className="mt-3 rounded-xl border-2 border-emerald-300 bg-emerald-50 p-3">
                                  <p className="text-sm font-bold text-emerald-950">
                                    🔐 Информация для доступа
                                  </p>

                                  <p className="mt-2 text-sm font-medium text-emerald-900">
                                    Код доступа:
                                  </p>

                                  <div className="mt-1 rounded-lg bg-white px-3 py-3 text-center">
                                    <span className="text-3xl font-extrabold tracking-[0.3em] text-emerald-900">
                                      {accessInfo.accessCode}
                                    </span>
                                  </div>

                                  {accessInfo.instruction && (
                                    <div className="mt-3">
                                      <p className="text-sm font-bold text-emerald-950">
                                        📌 Инструкция
                                      </p>

                                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-emerald-950">
                                        {accessInfo.instruction}
                                      </p>
                                    </div>
                                  )}
                                </div>
                              )}

                            {isAwaitingCancel &&
                              renderCancelConfirmation(booking)}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {accessInfoLoading &&
                    myActiveBookings.length > 0 && (
                      <p className="mt-3 text-center text-xs text-green-800">
                        Загружаем информацию для доступа...
                      </p>
                    )}

                  {accessInfoError &&
                    myActiveBookings.length > 0 && (
                      <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                        Не удалось загрузить код доступа. Попробуйте
                        обновить приложение немного позже.
                      </p>
                    )}
                </section>

                <h2 className="mb-3 text-lg font-bold text-slate-900">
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
                          setSelectedGazebo(null);
                          setDuration(2);
                          setUntilEndOfDay(false);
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

                        <span className="block text-sm font-bold">
                          {date.getDate()}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Выбор времени и беседки */}
                {selectedDate && (
                  <section className="mt-6 rounded-2xl border border-slate-300 bg-slate-50 p-4">
                    <h2 className="text-lg font-bold text-slate-900">
                      Выберите время
                    </h2>

                    {selectedStart !== null && (
                      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-white p-3">
                        <div>
                          <p className="font-bold text-slate-900">
                            {formatBookingDate(selectedDate)}
                          </p>

                          <p className="text-sm font-semibold text-slate-800">
                            {selectedStart}:00–{displayedEndTime}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStart(null);
                            setSelectedGazebo(null);
                            setDuration(2);
                            setUntilEndOfDay(false);
                          }}
                          className="rounded-lg bg-slate-200 px-3 py-2 text-xs font-bold text-slate-700"
                        >
                          Изменить
                        </button>
                      </div>
                    )}

                    {selectedStart === null ? (
                      <div className="mt-4 grid grid-cols-4 gap-2">
                        {BOOKING_START_HOURS.map((hour) => (
                          <button
                            key={hour}
                            type="button"
                            onClick={() => setSelectedStart(hour)}
                            className="rounded-xl bg-white p-3 text-center font-bold text-slate-900 shadow-sm hover:bg-slate-50 active:bg-slate-100"
                          >
                            {hour}:00
                          </button>
                        ))}
                      </div>
                    ) : (
                      <>
                        <div className="mt-4 grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-sm font-bold text-slate-900">
                              Продолжительность
                            </label>

                            <select
                              value={duration}
                              onChange={(event) =>
                                setDuration(Number(event.target.value))
                              }
                              disabled={untilEndOfDay}
                              className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                            >
                              <option value={2}>2 часа</option>
                              <option value={4}>4 часа</option>
                              <option value={6}>6 часов</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-sm font-bold text-slate-900">
                              Всё до конца дня
                            </label>

                            <button
                              type="button"
                              onClick={() => setUntilEndOfDay(!untilEndOfDay)}
                              disabled={duration > 2}
                              className={`mt-2 w-full rounded-xl p-3 font-bold ${
                                untilEndOfDay
                                  ? "bg-green-700 text-white"
                                  : "bg-slate-200 text-slate-900"
                              } ${duration > 2 ? "opacity-50" : ""}`}
                            >
                              {untilEndOfDay ? "Да" : "Нет"}
                            </button>
                          </div>
                        </div>

                        <div className="mt-4">
                          <label className="block text-sm font-bold text-slate-900">
                            Выберите беседку
                          </label>

                          <div className="mt-2 grid grid-cols-3 gap-2">
                            {Array.from({ length: 12 }, (_, index) => (
                              <button
                                key={index + 1}
                                type="button"
                                onClick={() => setSelectedGazebo(index + 1)}
                                disabled={
                                  selectedStart === null ||
                                  !isSelectedGazeboAvailable(duration)
                                }
                                className={`rounded-xl p-3 text-center font-bold ${
                                  selectedGazebo === index + 1
                                    ? "bg-green-800 text-white"
                                    : isSelectedGazeboAvailable(duration)
                                      ? "bg-slate-200 text-slate-900 hover:bg-slate-300 active:bg-slate-400"
                                      : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                {index + 1}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="mt-6">
                          <button
                            type="button"
                            onClick={confirmBooking}
                            disabled={
                              bookingSubmitting ||
                              selectedStart === null ||
                              selectedGazebo === null ||
                              !isSelectedGazeboAvailable(duration)
                            }
                            className="w-full rounded-xl bg-green-800 py-4 font-bold text-white disabled:opacity-50"
                          >
                            {bookingSubmitting
                              ? "Создаем бронь..."
                              : "Подтвердить бронирование"}
                          </button>
                        </div>

                        {message && (
                          <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-900">
                            {message}
                          </div>
                        )}
                      </>
                    )}
                  </section>
                )}

                {/* Список беседок с занятостью */}
                <section className="mt-6 rounded-2xl border border-slate-300 bg-slate-50 p-4">
                  <h2 className="text-lg font-bold text-slate-900">
                    Занятость беседок
                  </h2>

                  {loading ? (
                    <p className="mt-3 text-sm text-slate-700">
                      Загружаем занятость...
                    </p>
                  ) : error ? (
                    <div className="mt-3 rounded-xl bg-red-50 p-3 text-center">
                      <p className="text-sm font-medium text-red-900">
                        {error}
                      </p>

                      <button
                        type="button"
                        onClick={refreshBookings}
                        className="mt-2 w-full rounded-xl bg-red-700 py-2 font-bold text-white"
                      >
                        Повторить
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3">
                      {Array.from({ length: 12 }, (_, index) => {
                        const gazeboNumber = index + 1;
                        const hours = Array.from(
                          { length: 24 },
                          (_, hour) => {
                            const booking = getGazeboHourBooking(
                              gazeboNumber,
                              hour
                            );
                            const block = getGazeboHourBlock(
                              gazeboNumber,
                              hour
                            );

                            if (booking) {
                              return (
                                <div
                                  key={hour}
                                  className="h-6 w-full rounded border border-green-400 bg-green-200 text-center text-xs font-bold text-green-900"
                                >
                                  {getBookingLabel(booking)}
                                </div>
                              );
                            }

                            if (block) {
                              return (
                                <div
                                  key={hour}
                                  className="h-6 w-full rounded border border-red-400 bg-red-200 text-center text-xs font-bold text-red-900"
                                >
                                  Закрыто
                                </div>
                              );
                            }

                            return (
                              <div
                                key={hour}
                                className="h-6 w-full rounded border border-slate-300 bg-slate-100 text-center text-xs font-bold text-slate-500"
                              >
                                ✅
                              </div>
                            );
                          }
                        );

                        return (
                          <div key={gazeboNumber} className="mb-4">
                            <h3 className="text-center font-bold text-slate-900">
                              Беседка №{gazeboNumber}
                            </h3>

                            <div className="mt-2 grid grid-cols-24 gap-px bg-slate-300">
                              {hours}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}
          
          {/* Тестовая кнопка для обхода проверки привязки */}
          <div className="mt-6 rounded-2xl border border-blue-300 bg-blue-50 p-4">
            <h2 className="text-lg font-bold text-blue-950">
              Тестовая кнопка
            </h2>
            <p className="mt-2 text-sm text-blue-900">
              Используйте эту кнопку для обхода проверки привязки к Telegram
            </p>
            <button
              type="button"
              onClick={() => setForceActiveMembership(!forceActiveMembership)}
              className={`mt-3 w-full rounded-xl p-3 font-bold ${
                forceActiveMembership
                  ? "bg-red-700 text-white"
                  : "bg-blue-700 text-white"
              }`}
            >
              {forceActiveMembership
                ? "Отключить тестовый режим"
                : "Включить тестовый режим"}
            </button>
            {forceActiveMembership && (
              <p className="mt-2 text-xs text-blue-800">
                Тестовый режим включен. Привязка к Telegram не требуется.
              </p>
            )}
          </div>

          {/* Показываем сообщение об отсутствии привязки только если нет тестового режима */}
          {!membershipLoading &&
            !membershipError &&
            membership?.status !== "active" &&
            !forceActiveMembership && (
              <div className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4">
                <h2 className="text-lg font-bold text-amber-950">
                  ⚠️ Привязка к Telegram отсутствует
                </h2>
                <p className="mt-2 text-sm text-amber-900">
                  Для использования функционала бронирования необходимо привязать
                  ваш аккаунт к Telegram.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    // Здесь должна быть логика перехода к привязке
                    alert("Переход к привязке к Telegram");
                  }}
                  className="mt-3 w-full rounded-xl bg-amber-700 py-2 font-bold text-white"
                >
                  Привязать аккаунт
                </button>
              </div>
            )}
        </div>
      </div>
    </main>
  );
}