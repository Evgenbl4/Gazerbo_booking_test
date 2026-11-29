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

type CheckStatus = "loading" | "allowed" | "denied" | "error";

export default function AdminPage() {
  const [status, setStatus] = useState<CheckStatus>("loading");
  const [errorMessage, setErrorMessage] = useState("");

  async function checkAdmin() {
    setStatus("loading");
    setErrorMessage("");

    try {
      const webApp = window.Telegram?.WebApp;
      const initData = webApp?.initData;

      if (!initData) {
        setStatus("error");
        setErrorMessage(
          "Не удалось получить данные Telegram. Откройте приложение через Telegram."
        );
        return;
      }

      webApp.ready();
      webApp.expand();

      const response = await fetch("/api/admin/check", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ initData }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        setStatus("error");
        setErrorMessage(
          result.error || "Не удалось проверить права администратора."
        );
        return;
      }

      setStatus(result.isAdmin ? "allowed" : "denied");
    } catch (error) {
      console.error("Ошибка проверки администратора:", error);
      setStatus("error");
      setErrorMessage("Не удалось связаться с сервером. Попробуйте ещё раз.");
    }
  }

  useEffect(() => {
    checkAdmin();
  }, []);

  return (
    <main className="min-h-screen bg-gray-100 px-4 py-6 text-gray-900">
      <div className="mx-auto w-full max-w-xl">
        <header className="mb-6">
          <h1 className="text-2xl font-bold">Панель администратора</h1>
          <p className="mt-1 text-sm text-gray-500">
            Управление бронированием беседок
          </p>
        </header>

        {status === "loading" && (
          <section className="rounded-2xl bg-white p-6 text-center shadow-sm">
            <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-blue-600" />
            <p className="font-medium">Проверяем права доступа...</p>
          </section>
        )}

        {status === "allowed" && (
          <section className="rounded-2xl bg-white p-6 shadow-sm">
            <div className="mb-4 rounded-xl bg-green-50 p-4 text-green-800">
              <p className="font-semibold">✓ Доступ разрешён</p>
              <p className="mt-1 text-sm">
                Ваш Telegram-аккаунт подтверждён как администратор.
              </p>
            </div>

            <h2 className="text-lg font-semibold">
              Управление беседками
            </h2>

            <p className="mt-2 text-sm leading-6 text-gray-600">
              Проверка доступа работает. Следующим шагом добавим сюда список
              бронирований, управление блокировками беседок и привязками
              жильцов.
            </p>
          </section>
        )}

        {status === "denied" && (
          <section className="rounded-2xl bg-white p-6 shadow-sm">
            <div className="rounded-xl bg-red-50 p-4 text-red-800">
              <p className="font-semibold">Доступ запрещён</p>
              <p className="mt-1 text-sm">
                Ваш Telegram-аккаунт не найден среди администраторов.
              </p>
            </div>
          </section>
        )}

        {status === "error" && (
          <section className="rounded-2xl bg-white p-6 shadow-sm">
            <div className="rounded-xl bg-red-50 p-4 text-red-800">
              <p className="font-semibold">Не удалось проверить доступ</p>
              <p className="mt-1 text-sm">{errorMessage}</p>
            </div>

            <button
              type="button"
              onClick={checkAdmin}
              className="mt-5 min-h-12 w-full rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white active:bg-blue-700"
            >
              Повторить проверку
            </button>
          </section>
        )}
      </div>
    </main>
  );
}