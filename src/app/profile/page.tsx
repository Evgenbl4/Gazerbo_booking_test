"use client";

import { useState, useEffect } from "react";
import Link from "next/link";

// Types
type Platform = "telegram" | "max";
type UnitType = "flat" | "apartment";

interface Membership {
  id: number;
  status: "active" | "pending" | "rejected";
  unitId?: number;
  unitType: UnitType;
  unitNumber: number;
  unitLetter: string;
}

// Constants
const UNIT_TYPES: UnitType[] = ["flat", "apartment"];

function dateKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export default function ProfilePage() {
  const todayKey = dateKey(new Date());

  const [platform, setPlatform] = useState<Platform | null>(null);
  const [initData, setInitData] = useState("");
  const [platformReady, setPlatformReady] = useState(false);
  const [platformChecking, setPlatformChecking] = useState(true);

  const [membership, setMembership] = useState<Membership | null>(null);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [membershipError, setMembershipError] = useState(false);

  const [unitType, setUnitType] = useState<UnitType | "">("");
  const [unitNumber, setUnitNumber] = useState("");
  const [unitLetter, setUnitLetter] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  // Определение платформы и авторизация.
  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function connectApp() {
      const telegram = window.Telegram?.WebApp;
      const max = window.WebApp;

      let detectedPlatform: Platform | null = null;
      let data = "";

      if (telegram?.initData) {
        detectedPlatform = "telegram";
        data = telegram.initData;
      } else if (max?.initData) {
        detectedPlatform = "max";
        data = max.initData;
      }

      if (!detectedPlatform || !data) {
        attempts++;

        if (attempts < 50 && !cancelled) {
          timer = setTimeout(connectApp, 200);
        } else if (!cancelled) {
          setPlatformChecking(false);
        }

        return;
      }

      if (cancelled) return;

      setPlatform(detectedPlatform);
      setInitData(data);

      if (detectedPlatform === "telegram") {
        telegram?.ready();
        telegram?.expand();
      } else {
        max?.ready?.();
        max?.expand?.();
      }

      try {
        const authUrl =
          detectedPlatform === "telegram"
            ? "/api/telegram"
            : "/api/max/auth";

        const response = await fetch(authUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ initData: data }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error ||
              `Ошибка авторизации ${detectedPlatform.toUpperCase()}`
          );
        }

        if (!cancelled) {
          setPlatformReady(true);
        }
      } catch (error) {
        console.error("Ошибка авторизации:", error);

        if (!cancelled) {
          setPlatformReady(false);
        }
      } finally {
        if (!cancelled) {
          setPlatformChecking(false);
        }
      }
    }

    connectApp();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Проверка привязки помещения.
  async function loadMembership(data = initData) {
    if (!data || !platform) return;

    setMembershipLoading(true);
    setMembershipError(false);

    try {
      const response = await fetch(
        `/api/unit?initData=${encodeURIComponent(data)}`,
        {
          cache: "no-store",
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось проверить привязку"
        );
      }

      const membershipData = result.membership ?? null;

      if (membershipData) {
        setMembership({
          id: Number(membershipData.id),
          status: membershipData.status,
          unitId:
            membershipData.unitId !== undefined
              ? Number(membershipData.unitId)
              : membershipData.unit_id !== undefined
                ? Number(membershipData.unit_id)
                : undefined,
          unitType: membershipData.unitType ?? membershipData.unit_type,
          unitNumber: Number(membershipData.unitNumber ?? membershipData.unit_number),
          unitLetter: membershipData.unitLetter ?? membershipData.unit_letter ?? "",
        });
      } else {
        setMembership(null);
      }
    } catch (error) {
      console.error("Ошибка проверки привязки:", error);
      setMembershipError(true);
    } finally {
      setMembershipLoading(false);
    }
  }

  // Первоначальная загрузка данных.
  useEffect(() => {
    if (platformReady && initData && platform) {
      loadMembership(initData);
    }
  }, [platformReady, initData, platform]);

  // Привязка помещения.
  async function bindUnit() {
    if (!initData || !unitType || !unitNumber) {
      setMessage("Заполните все обязательные поля.");
      return;
    }

    setSubmitting(true);
    setMessage("");

    try {
      const response = await fetch("/api/unit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          unitType,
          unitNumber: Number(unitNumber),
          unitLetter,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось привязать помещение."
        );
      }

      setMessage("Помещение успешно привязано.");

      // Обновляем информацию о привязке
      await loadMembership();
      setSubmitting(false);
    } catch (error) {
      console.error("Ошибка привязки помещения:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось привязать помещение."
      );

      setSubmitting(false);
    }
  }

  // Отвязка помещения.
  async function unbindUnit() {
    if (!initData || !membership) {
      return;
    }

    try {
      const response = await fetch("/api/unit", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось отвязать помещение."
        );
      }

      setMessage("Помещение успешно отвязано.");

      // Обновляем информацию о привязке
      await loadMembership();
    } catch (error) {
      console.error("Ошибка отвязки помещения:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось отвязать помещение."
      );
    }
  }

  return (
    <main className="min-h-screen bg-slate-100 px-3 py-6">
      <div className="mx-auto max-w-md overflow-hidden rounded-3xl bg-white shadow-lg">
        <header className="bg-green-800 px-5 py-7 text-center text-white">
          <div className="text-4xl">👤</div>

          <h1 className="mt-2 text-2xl font-bold">
            Профиль
          </h1>
        </header>

        <div className="p-4">
          {/* Подключение платформы */}
          {platformChecking && (
            <div className="mb-5 rounded-xl bg-blue-50 p-4 text-sm text-blue-900">
              Подключаем приложение...
            </div>
          )}

          {!platformChecking && !platformReady && (
            <div className="mb-5 rounded-xl bg-amber-100 p-4 text-sm font-medium text-amber-900">
              Не удалось подключиться к приложению. Закройте его и откройте
              снова через бота.
            </div>
          )}

          {/* Основная часть страницы */}
          {platformReady && (
            <>
              <Link
                href="/"
                className="mb-3 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
              >
                ← Вернуться к бронированию
              </Link>

              {/* Статус ошибки */}
              {membershipError && (
                <div className="mb-5 rounded-2xl border border-red-300 bg-red-50 p-4">
                  <h2 className="font-bold text-red-900">
                    Ошибка проверки привязки
                  </h2>

                  <p className="mt-2 text-sm text-red-900">
                    Возникла техническая ошибка при проверке. Попробуйте
                    ещё раз.
                  </p>

                  <button
                    type="button"
                    onClick={() => loadMembership()}
                    className="mt-4 w-full rounded-xl bg-red-700 py-3 font-bold text-white"
                  >
                    Проверить снова
                  </button>
                </div>
              )}

              {/* Информация о привязке */}
              {membershipLoading && (
                <div className="mb-5 rounded-xl bg-blue-100 p-4 text-sm font-medium text-blue-900">
                  Проверяем привязку помещения...
                </div>
              )}

              {!membershipLoading && membership?.status === "active" && (
                <div className="mb-5 rounded-2xl border border-green-300 bg-green-50 p-4">
                  <h2 className="text-lg font-bold text-green-950">
                    Привязано к {membership.unitType === "flat" ? "квартире" : "апартаментам"} №{membership.unitNumber}{membership.unitLetter || ""}
                  </h2>

                  <div className="mt-3 flex w-full flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={unbindUnit}
                      className="min-h-12 w-full rounded-lg bg-red-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                    >
                      Отвязать помещение
                    </button>
                  </div>
                </div>
              )}

              {!membershipLoading && !membershipError && !membership && (
                <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-4">
                  <h2 className="text-lg font-bold text-amber-950">
                    Привяжите помещение
                  </h2>

                  <p className="mt-2 text-sm text-amber-950">
                    Для бронирования необходимо привязать квартиру или апартамент, где вы проживаете.
                  </p>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm font-bold text-slate-900">
                        Тип помещения
                      </label>

                      <select
                        value={unitType}
                        onChange={(event) => setUnitType(event.target.value as UnitType | "")}
                        className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                      >
                        <option value="">Выберите тип</option>
                        {UNIT_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {type === "flat" ? "Квартира" : "Апартаменты"}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900">
                        Номер помещения
                      </label>

                      <input
                        type="number"
                        value={unitNumber}
                        onChange={(event) => setUnitNumber(event.target.value)}
                        className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                        placeholder="Номер"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-sm font-bold text-slate-900">
                        Буква помещения (если есть)
                      </label>

                      <input
                        type="text"
                        value={unitLetter}
                        onChange={(event) => setUnitLetter(event.target.value)}
                        className="mt-2 w-full rounded-xl border-2 border-slate-400 bg-white p-3 font-medium text-slate-900"
                        placeholder="Буква"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={bindUnit}
                    disabled={submitting || !unitType || !unitNumber}
                    className="mt-4 w-full rounded-xl bg-green-800 py-3 font-bold text-white disabled:opacity-50"
                  >
                    {submitting ? "Привязываем..." : "Привязать помещение"}
                  </button>
                </div>
              )}

              {message && (
                <div className="mb-5 rounded-2xl border border-blue-300 bg-blue-50 p-4">
                  <p className="font-bold text-blue-900">{message}</p>
                </div>
              )}

              <Link
                href="/admin"
                className="mt-5 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
              >
                Панель администратора
              </Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}