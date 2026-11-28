"use client";

import { useState } from "react";

const days = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function Home() {
  const today = new Date();

  const [selectedDate, setSelectedDate] = useState(dateKey(today));
  const [selectedStart, setSelectedStart] = useState<number | null>(null);
  const [duration, setDuration] = useState(1);
  const [message, setMessage] = useState("");

  const dates = Array.from({ length: 14 }, (_, i) => {
    const date = new Date(today);
    date.setDate(today.getDate() + i);
    return date;
  });

  const selectedHour = selectedStart;

  function chooseHour(hour: number) {
    setSelectedStart(hour);
    setDuration(1);
    setMessage("");
  }

  function confirmBooking() {
    if (selectedHour === null) return;

    setMessage(
      `Выбрано ${selectedDate}, с ${selectedHour}:00 до ${selectedHour + duration}:00. Проверку свободных беседок подключим следующим этапом.`
    );
  }

  const availableDuration =
    selectedHour === null ? 0 : Math.min(6, 23 - selectedHour);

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
          <h2 className="mb-3 text-lg font-bold text-slate-800">
            Выберите дату
          </h2>

          <div className="grid grid-cols-7 gap-1">
            {dates.map((date) => {
              const key = dateKey(date);
              const active = selectedDate === key;

              return (
                <button
                  key={key}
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
                    {days[date.getDay()]}
                  </span>
                  <span className="mt-1 block text-lg font-bold">
                    {date.getDate()}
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

            <div className="mt-4 grid grid-cols-3 gap-2">
              {Array.from({ length: 13 }, (_, i) => i + 10).map((hour) => {
                const active = selectedStart === hour;

                return (
                  <button
                    key={hour}
                    onClick={() => chooseHour(hour)}
                    className={`rounded-xl border py-3 font-semibold ${
                      active
                        ? "border-green-700 bg-green-700 text-white"
                        : "border-green-200 bg-green-50 text-green-800"
                    }`}
                  >
                    {String(hour).padStart(2, "0")}:00
                  </button>
                );
              })}
            </div>

            <p className="mt-3 text-xs text-slate-500">
              Занятость беседок пока не подключена. Сейчас все часы показаны
              как условно доступные.
            </p>
          </div>

          {selectedStart !== null && (
            <section className="mt-7 rounded-2xl bg-slate-50 p-4">
              <h2 className="text-lg font-bold text-slate-800">
                Продолжительность
              </h2>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {Array.from(
                  { length: availableDuration },
                  (_, i) => i + 1
                ).map((hours) => (
                  <button
                    key={hours}
                    onClick={() => {
                      setDuration(hours);
                      setMessage("");
                    }}
                    className={`rounded-xl border py-3 font-semibold ${
                      duration === hours
                        ? "border-green-700 bg-green-700 text-white"
                        : "border-slate-300 bg-white text-slate-700"
                    }`}
                  >
                    {hours} ч.
                  </button>
                ))}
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
                onClick={confirmBooking}
                className="mt-4 w-full rounded-xl bg-green-700 py-4 font-bold text-white"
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