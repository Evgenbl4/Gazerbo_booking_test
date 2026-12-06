"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        ready: () => void;
        expand: () => void;
      };
    };
    WebApp?: {
      initData: string;
      ready?: () => void;
      expand?: () => void;
    };
  }
}

const days = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

const TELEGRAM_GROUP_LINK = "https://t.me/+svKZMIrp_XxhZmRi";

const LETTERED_APARTMENTS = [10, 14, 22, 39, 43];

type Platform = "telegram" | "max";

type Booking = {
  id: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  gazebo_number: number;
  unit_type?: "flat" | "apartment" | null;
  unit_number?: number | null;
  unit_letter?: string | null;
  status?: string;
};

type AccessBooking = {
  id: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  gazebo_number: number;
};

type AccessInfo = {
  success: boolean;
  available: boolean;
  accessCode: string | null;
  instruction: string;
  bookings: AccessBooking[];
};

type GazeboBlock = {
  id: number;
  gazebo_number: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  reason: string | null;
};

type Membership = {
  id: number;
  status: "active" | "pending";
  unitId?: number;
  unitType: "flat" | "apartment";
  unitNumber: number;
  unitLetter?: string;
};

type CancelSource = "list" | "calendar";

function dateKey(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

function dateFromKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

function addDays(key: string, amount: number) {
  const date = dateFromKey(key);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function formatBookingDate(key: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
  }).format(dateFromKey(key));
}

function hourFromTime(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours + minutes / 60;
}

function isGazeboFree(
  gazeboNumber: number,
  date: string,
  start: number,
  duration: number,
  bookings: Booking[],
  blocks: GazeboBlock[]
) {
  const end = start + duration;

  const hasBooking = bookings.some((booking) => {
    if (
      booking.booking_date !== date ||
      booking.gazebo_number !== gazeboNumber
    ) {
      return false;
    }

    const bookingStart = hourFromTime(booking.start_time);
    const bookingEnd = hourFromTime(booking.end_time);

    return start < bookingEnd && end > bookingStart;
  });

  const hasBlock = blocks.some((block) => {
    if (
      block.booking_date !== date ||
      block.gazebo_number !== gazeboNumber
    ) {
      return false;
    }

    const blockStart = hourFromTime(block.start_time);
    const blockEnd = hourFromTime(block.end_time);

    return start < blockEnd && end > blockStart;
  });

  return !hasBooking && !hasBlock;
}

function getBookingLabel(booking: Booking) {
  if (
    booking.unit_type === "flat" &&
    booking.unit_number !== null &&
    booking.unit_number !== undefined
  ) {
    return `Кв. ${booking.unit_number}`;
  }

  if (
    booking.unit_type === "apartment" &&
    booking.unit_number !== null &&
    booking.unit_number !== undefined
  ) {
    return `Ап. ${booking.unit_number}${booking.unit_letter || ""}`;
  }

  return "Занято";
}

function normalizeMembership(raw: any): Membership | null {
  if (!raw) return null;

  return {
    id: Number(raw.id),
    status: raw.status,
    unitId:
      raw.unitId !== undefined
        ? Number(raw.unitId)
        : raw.unit_id !== undefined
          ? Number(raw.unit_id)
          : undefined,
    unitType: raw.unitType ?? raw.unit_type,
    unitNumber: Number(raw.unitNumber ?? raw.unit_number),
    unitLetter: raw.unitLetter ?? raw.unit_letter ?? "",
  };
}

export default function Home() {
  const todayKey = dateKey(new Date());
  const lastDate = addDays(todayKey, 14);

  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [selectedStart, setSelectedStart] = useState<number | null>(null);
  const [selectedGazebo, setSelectedGazebo] = useState<number | null>(null);

  const [duration, setDuration] = useState(2);
  const [untilEndOfDay, setUntilEndOfDay] = useState(false);

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [blocks, setBlocks] = useState<GazeboBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  const [cancellingBookingId, setCancellingBookingId] = useState<number | null>(
    null
  );

  const [bookingToCancel, setBookingToCancel] = useState<Booking | null>(null);
  const [cancelSource, setCancelSource] = useState<CancelSource>("calendar");

  const [platform, setPlatform] = useState<Platform | null>(null);
  const [initData, setInitData] = useState("");
  const [platformReady, setPlatformReady] = useState(false);
  const [platformChecking, setPlatformChecking] = useState(true);

  const [membership, setMembership] = useState<Membership | null>(null);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [membershipError, setMembershipError] = useState(false);

  const [groupAccessDenied, setGroupAccessDenied] = useState(false);

  const [isAdmin, setIsAdmin] = useState(false);
  const [adminChecking, setAdminChecking] = useState(false);

  const [unitType, setUnitType] = useState<"flat" | "apartment">("flat");
  const [unitNumber, setUnitNumber] = useState("");

  const [accessInfo, setAccessInfo] = useState<AccessInfo | null>(null);
  const [accessInfoLoading, setAccessInfoLoading] = useState(false);
  const [accessInfoError, setAccessInfoError] = useState(false);

  const bookingsRequestId = useRef(0);
  const accessRequestId = useRef(0);

  const isTelegram = platform === "telegram";
  const isMax = platform === "max";

  const apiPrefix = isMax ? "/api/max" : "/api";

  const effectiveDuration =
    selectedStart === null
      ? duration
      : untilEndOfDay
        ? 23 - selectedStart
        : duration;

  // Обновление календаря без использования кэша.
  const refreshBookings = useCallback(async () => {
    const requestId = ++bookingsRequestId.current;

    const response = await fetch(
      `/api/bookings?from=${todayKey}&to=${lastDate}&_=${Date.now()}`,
      {
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache",
          Pragma: "no-cache",
        },
      }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.error || "Не удалось загрузить бронирования");
    }

    if (requestId !== bookingsRequestId.current) {
      return;
    }

    setBookings(result.bookings ?? []);
    setBlocks(result.blocks ?? []);
    setError("");
  }, [todayKey, lastDate]);

  // Получение кода доступа и инструкции.
  const refreshAccessInfo = useCallback(
    async (data = initData, currentPlatform = platform) => {
      if (!data || !currentPlatform) {
        setAccessInfo(null);
        return;
      }

      const requestId = ++accessRequestId.current;

      const url =
        currentPlatform === "max"
          ? "/api/max/access-info"
          : "/api/access-info";

      try {
        setAccessInfoLoading(true);
        setAccessInfoError(false);

        const response = await fetch(
          `${url}?initData=${encodeURIComponent(data)}&_=${Date.now()}`,
          {
            cache: "no-store",
            headers: {
              "Cache-Control": "no-cache",
              Pragma: "no-cache",
            },
          }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Не удалось загрузить информацию о доступе"
          );
        }

        if (requestId !== accessRequestId.current) {
          return;
        }

        setAccessInfo(result);
      } catch (error) {
        console.error("Ошибка загрузки информации о доступе:", error);

        if (requestId === accessRequestId.current) {
          setAccessInfo(null);
          setAccessInfoError(true);
        }
      } finally {
        if (requestId === accessRequestId.current) {
          setAccessInfoLoading(false);
        }
      }
    },
    [initData, platform]
  );

  // Первоначальная загрузка календаря.
  useEffect(() => {
    let cancelled = false;

    async function loadBookings() {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          `/api/bookings?from=${todayKey}&to=${lastDate}&_=${Date.now()}`,
          {
            cache: "no-store",
            headers: {
              "Cache-Control": "no-cache",
              Pragma: "no-cache",
            },
          }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Не удалось загрузить бронирования"
          );
        }

        if (!cancelled) {
          setBookings(result.bookings ?? []);
          setBlocks(result.blocks ?? []);
        }
      } catch (error) {
        console.error("Ошибка загрузки календаря:", error);

        if (!cancelled) {
          setError(
            error instanceof Error
              ? error.message
              : "Не удалось загрузить занятость."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadBookings();

    return () => {
      cancelled = true;
    };
  }, [todayKey, lastDate]);

  // Автоматическое обновление календаря каждые 10 секунд.
  useEffect(() => {
    const update = async () => {
      if (document.visibilityState !== "visible") {
        return;
      }

      try {
        await refreshBookings();
      } catch (error) {
        console.error("Ошибка автоматического обновления календаря:", error);
      }
    };

    const interval = setInterval(update, 10_000);

    const handleFocus = () => {
      update();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        update();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [refreshBookings]);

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

  // Проверка прав администратора Telegram.
  useEffect(() => {
    if (!isTelegram || !platformReady || !initData) return;

    let cancelled = false;

    async function checkAdmin() {
      setAdminChecking(true);

      try {
        const response = await fetch("/api/admin/check", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ initData }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.error || "Не удалось проверить права администратора."
          );
        }

        if (!cancelled) {
          setIsAdmin(Boolean(result.isAdmin));
        }
      } catch (error) {
        console.error("Ошибка проверки администратора:", error);

        if (!cancelled) {
          setIsAdmin(false);
        }
      } finally {
        if (!cancelled) {
          setAdminChecking(false);
        }
      }
    }

    checkAdmin();

    return () => {
      cancelled = true;
    };
  }, [isTelegram, platformReady, initData]);

  // Проверка привязки помещения.
  async function loadMembership(data = initData) {
    if (!data || !platform) return;

    setMembershipLoading(true);
    setMembershipError(false);
    setGroupAccessDenied(false);

    try {
      const response = await fetch(
        `${apiPrefix}/unit?initData=${encodeURIComponent(data)}`,
        {
          cache: "no-store",
        }
      );

      const result = await response.json();

      if (
        isTelegram &&
        (response.status === 403 ||
          result.code === "GROUP_MEMBERSHIP_REQUIRED")
      ) {
        setGroupAccessDenied(true);
        setMembership(null);
        setAccessInfo(null);
        return;
      }

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось проверить привязку"
        );
      }

      const nextMembership = normalizeMembership(result.membership ?? null);

      setMembership(nextMembership);

      if (nextMembership?.status !== "active") {
        setAccessInfo(null);
      }
    } catch (error) {
      console.error("Ошибка проверки привязки:", error);
      setMembershipError(true);
    } finally {
      setMembershipLoading(false);
    }
  }

  useEffect(() => {
    if (platformReady && initData && platform) {
      loadMembership(initData);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platformReady, initData, platform]);

  // Загружаем код доступа после подтверждения привязки.
  // Обновляем его раз в минуту.
  useEffect(() => {
    if (
      !platformReady ||
      !initData ||
      !platform ||
      membership?.status !== "active" ||
      groupAccessDenied
    ) {
      setAccessInfo(null);
      return;
    }

    let cancelled = false;

    const load = async () => {
      if (cancelled) return;
      await refreshAccessInfo(initData, platform);
    };

    load();

    const interval = setInterval(load, 60_000);

    const handleFocus = () => {
      load();
    };

    window.addEventListener("focus", handleFocus);

    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [
    platformReady,
    initData,
    platform,
    membership?.status,
    membership?.unitNumber,
    membership?.unitType,
    membership?.unitLetter,
    groupAccessDenied,
    refreshAccessInfo,
  ]);

  // Привязка помещения.
  async function connectUnit() {
    if (!initData || !platformReady || !platform) {
      return;
    }

    if (!unitNumber) {
      setMessage("Выберите номер помещения.");
      return;
    }

    let number: number;
    let letter = "";

    if (unitType === "apartment" && unitNumber.endsWith("А")) {
      number = Number(unitNumber.slice(0, -1));
      letter = "А";
    } else {
      number = Number(unitNumber);
    }

    if (!Number.isInteger(number) || number < 1) {
      setMessage("Выберите корректный номер помещения.");
      return;
    }

    if (unitType === "flat" && number > 136) {
      setMessage("Номер квартиры должен быть от 1 до 136.");
      return;
    }

    if (unitType === "apartment") {
      if (letter === "А" && !LETTERED_APARTMENTS.includes(number)) {
        setMessage("Такого апартамента с литерой А нет.");
        return;
      }

      if (letter === "" && (number < 1 || number > 56)) {
        setMessage("Обычный номер апартамента должен быть от 1 до 56.");
        return;
      }
    }

    setMembershipLoading(true);
    setMessage("");

    try {
      const response = await fetch(`${apiPrefix}/unit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          unitType,
          unitNumber: number,
          unitLetter: letter,
        }),
      });

      const result = await response.json();

      if (
        isTelegram &&
        (response.status === 403 ||
          result.code === "GROUP_MEMBERSHIP_REQUIRED")
      ) {
        setGroupAccessDenied(true);
        setMembership(null);
        return;
      }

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
      setMembershipLoading(false);
    }
  }

  // Проверка принадлежности брони помещению пользователя.
  function isMyBooking(booking: Booking) {
    if (!membership || membership.status !== "active") {
      return false;
    }

    return (
      booking.unit_type === membership.unitType &&
      booking.unit_number === membership.unitNumber &&
      (booking.unit_letter || "") === (membership.unitLetter || "")
    );
  }

  // Мои активные бронирования.
  const myActiveBookings = bookings
    .filter((booking) => {
      const isActive = !booking.status || booking.status === "active";

      return isActive && isMyBooking(booking);
    })
    .sort((a, b) => {
      const dateCompare = a.booking_date.localeCompare(b.booking_date);

      if (dateCompare !== 0) return dateCompare;

      return a.start_time.localeCompare(b.start_time);
    });

  // Получаем информацию о доступе именно для конкретной брони.
  function getAccessBooking(bookingId: number) {
    return accessInfo?.bookings?.find(
      (accessBooking) => accessBooking.id === bookingId
    );
  }

  // Открыть подтверждение отмены.
  function openCancelConfirmation(
    booking: Booking,
    source: CancelSource
  ) {
    setBookingToCancel(booking);
    setCancelSource(source);
    setSelectedStart(null);
    setSelectedGazebo(null);
    setUntilEndOfDay(false);
    setDuration(2);
    setMessage("");
  }

  // Мгновенно удаляем отменённую бронь из интерфейса.
  function removeBookingFromInterface(bookingId: number) {
    setBookings((previous) =>
      previous.filter((booking) => booking.id !== bookingId)
    );

    setAccessInfo((previous) => {
      if (!previous) return previous;

      const nextBookings = previous.bookings.filter(
        (booking) => booking.id !== bookingId
      );

      return {
        ...previous,
        bookings: nextBookings,
        available:
          nextBookings.length > 0 && Boolean(previous.accessCode),
      };
    });

    setBookingToCancel(null);
    setSelectedStart(null);
    setSelectedGazebo(null);
    setUntilEndOfDay(false);
    setDuration(2);
  }

  // Выполнение отмены после подтверждения пользователем.
  async function cancelBooking(booking: Booking) {
    if (!initData || !isMyBooking(booking)) {
      setMessage("Вы можете отменить только бронирование своего помещения.");
      return;
    }

    if (cancellingBookingId !== null) {
      return;
    }

    const currentBooking = bookings.find(
      (item) => item.id === booking.id
    );

    if (!currentBooking || currentBooking.status === "cancelled") {
      setMessage("Эта бронь уже отменена.");
      return;
    }

    setCancellingBookingId(booking.id);
    setMessage("");

    try {
      const cancelUrl = isMax
        ? "/api/max/bookings/cancel"
        : "/api/bookings/cancel";

      const response = await fetch(cancelUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          initData,
          bookingId: booking.id,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось отменить бронирование."
        );
      }

      removeBookingFromInterface(booking.id);

      setMessage("Бронирование успешно отменено.");

      await Promise.allSettled([
        refreshBookings(),
        refreshAccessInfo(),
      ]);
    } catch (error) {
      console.error("Ошибка отмены бронирования:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось отменить бронирование."
      );

      await Promise.allSettled([
        refreshBookings(),
        refreshAccessInfo(),
      ]);
    } finally {
      setCancellingBookingId(null);
    }
  }

  // Блок подтверждения отмены.
  function renderCancelConfirmation(booking: Booking) {
    const isCancelling = cancellingBookingId === booking.id;

    return (
      <div className="mt-3 w-full rounded-xl border-2 border-red-300 bg-red-50 p-4">
        <p className="text-base font-bold text-red-900">
          Вы действительно хотите отменить эту бронь?
        </p>

        <div className="mt-2 rounded-lg bg-white p-3">
          <p className="font-bold text-slate-900">
            {formatBookingDate(booking.booking_date)}
          </p>

          <p className="mt-1 text-sm font-semibold text-slate-800">
            {booking.start_time.slice(0, 5)}–
            {booking.end_time.slice(0, 5)}
          </p>

          <p className="mt-1 text-sm font-semibold text-green-800">
            Беседка №{booking.gazebo_number}
          </p>
        </div>

        <div className="mt-3 flex w-full flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={cancellingBookingId !== null}
            onClick={() => setBookingToCancel(null)}
            className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-800 disabled:opacity-50"
          >
            Нет, оставить бронь
          </button>

          <button
            type="button"
            disabled={cancellingBookingId !== null}
            onClick={() => cancelBooking(booking)}
            className="min-h-12 w-full rounded-lg bg-red-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {isCancelling ? "Отменяем..." : "Да, отменить бронь"}
          </button>
        </div>
      </div>
    );
  }

  // Проверка свободного времени выбранной беседки.
  function isSelectedGazeboAvailable(hours: number) {
    if (selectedStart === null || selectedGazebo === null) {
      return false;
    }

    return isGazeboFree(
      selectedGazebo,
      selectedDate,
      selectedStart,
      hours,
      bookings,
      blocks
    );
  }

  // Получение бронирования конкретной беседки на конкретный час.
  function getGazeboHourBooking(gazeboNumber: number, hour: number) {
    return bookings.find((booking) => {
      if (
        booking.booking_date !== selectedDate ||
        booking.gazebo_number !== gazeboNumber
      ) {
        return false;
      }

      const start = hourFromTime(booking.start_time);
      const end = hourFromTime(booking.end_time);

      return hour >= start && hour < end;
    });
  }

  // Получение закрытия конкретной беседки на конкретный час.
  function getGazeboHourBlock(gazeboNumber: number, hour: number) {
    return blocks.find((block) => {
      if (
        block.booking_date !== selectedDate ||
        block.gazebo_number !== gazeboNumber
      ) {
        return false;
      }

      const start = hourFromTime(block.start_time);
      const end = hourFromTime(block.end_time);

      return hour >= start && hour < end;
    });
  }

  // Создание бронирования.
  async function confirmBooking() {
    if (
      selectedStart === null ||
      selectedGazebo === null ||
      !initData ||
      bookingSubmitting
    ) {
      return;
    }

    const bookingDuration = untilEndOfDay
      ? 23 - selectedStart
      : duration;

    if (bookingDuration < 2) {
      setMessage("Минимальная продолжительность бронирования — 2 часа.");
      return;
    }

    if (!untilEndOfDay && (bookingDuration < 2 || bookingDuration > 6)) {
      setMessage("Обычное бронирование возможно от 2 до 6 часов.");
      return;
    }

    if (!isSelectedGazeboAvailable(bookingDuration)) {
      setMessage(
        "Выбранный интервал занят или беседка закрыта. Выберите другое время."
      );
      return;
    }

    if (isMax && !membership?.unitId) {
      setMessage(
        "Не удалось определить помещение. Обновите привязку в профиле."
      );
      return;
    }

    setBookingSubmitting(true);
    setMessage("");

    try {
      const bookingUrl = isMax
        ? "/api/max/bookings"
        : "/api/bookings";

      const body = isMax
        ? {
            initData,
            unitId: membership?.unitId,
            date: selectedDate,
            time: `${String(selectedStart).padStart(2, "0")}:00`,
            duration: bookingDuration,
            gazeboNumber: selectedGazebo,
            untilEndOfDay,
          }
        : {
            initData,
            bookingDate: selectedDate,
            startTime: `${String(selectedStart).padStart(2, "0")}:00`,
            durationHours: bookingDuration,
            gazeboNumber: selectedGazebo,
            untilEndOfDay,
          };

      const response = await fetch(bookingUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Не удалось создать бронирование."
        );
      }

      const gazeboNumber =
        result.booking?.gazebo_number ??
        result.result?.gazebo_number ??
        selectedGazebo;

      setMessage(
        `Бронирование успешно создано! Вам назначена беседка №${gazeboNumber}.`
      );

      setSelectedStart(null);
      setSelectedGazebo(null);
      setDuration(2);
      setUntilEndOfDay(false);

      await Promise.allSettled([
        refreshBookings(),
        refreshAccessInfo(),
      ]);
    } catch (error) {
      console.error("Ошибка создания бронирования:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Не удалось создать бронирование."
      );

      await Promise.allSettled([
        refreshBookings(),
        refreshAccessInfo(),
      ]);
    } finally {
      setBookingSubmitting(false);
    }
  }

  const dates = Array.from({ length: 15 }, (_, index) =>
    addDays(todayKey, index)
  );

  const unitName =
    membership?.unitType === "flat" ? "квартире" : "апартаменте";

  const apartmentOptions = [
    ...Array.from({ length: 56 }, (_, index) => ({
      value: String(index + 1),
      label: String(index + 1),
    })),
    ...LETTERED_APARTMENTS.map((number) => ({
      value: `${number}А`,
      label: `${number}А`,
    })),
  ];

  const maxNumber = unitType === "flat" ? 136 : 56;

  const maxNormalDuration =
    selectedStart === null
      ? 6
      : Math.min(6, 23 - selectedStart);

  const canBookUntilEndOfDay =
    selectedStart !== null && 23 - selectedStart >= 2;

  const displayedEndTime =
    selectedStart === null
      ? ""
      : untilEndOfDay
        ? "23:00"
        : `${String(selectedStart + duration).padStart(2, "0")}:00`;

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

          {/* Экран для пользователя Telegram, не состоящего в группе */}
          {platformReady && isTelegram && groupAccessDenied && (
            <section className="my-4 rounded-2xl border-2 border-red-200 bg-red-50 p-6 text-center">
              <div className="text-5xl">🚫</div>

              <h2 className="mt-4 text-xl font-bold text-red-900">
                Бронирование недоступно
              </h2>

              <p className="mt-3 text-sm leading-6 text-red-900">
                Для использования приложения необходимо состоять в общей
                Telegram-группе жильцов «Чат жильцов Оазис».
              </p>

              <p className="mt-3 text-sm text-red-800">
                Вступите в группу, а затем вернитесь в приложение.
                После вступления вы сможете привязать квартиру и
                бронировать беседки.
              </p>

              <a
                href={TELEGRAM_GROUP_LINK}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-6 block w-full rounded-xl bg-green-700 py-4 text-center font-bold text-white active:bg-green-800"
              >
                Перейти в группу
              </a>

              <button
                type="button"
                onClick={() => loadMembership()}
                className="mt-3 w-full rounded-xl border border-red-300 bg-white py-3 font-semibold text-red-900"
              >
                Я уже вступил — проверить снова
              </button>
            </section>
          )}

          {/* Основная часть приложения */}
          {platformReady && !(isTelegram && groupAccessDenied) && (
            <>
              <Link
                href="/profile"
                className="mb-3 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
              >
                👤 Мой профиль
              </Link>

              {isTelegram && isAdmin && (
                <a
                  href="/admin"
                  className="mb-5 block w-full rounded-xl bg-amber-500 py-3 text-center font-bold text-white active:bg-amber-600"
                >
                  🛠 Панель администратора
                </a>
              )}

              {isTelegram && adminChecking && (
                <div className="mb-5 text-center text-xs text-slate-500">
                  Проверяем права администратора...
                </div>
              )}

              {/* Проверка привязки */}
              {membershipLoading && (
                <div className="mb-5 rounded-xl bg-blue-100 p-4 text-sm font-medium text-blue-900">
                  Проверяем привязку помещения...
                </div>
              )}

              {membershipError && !membershipLoading && (
                <div className="mb-5 rounded-2xl border border-red-300 bg-red-50 p-4">
                  <h2 className="font-bold text-red-900">
                    Не удалось проверить привязку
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

              {/* Привязка отсутствует */}
              {!membershipLoading &&
                !membershipError &&
                !membership && (
                  <section className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-5">
                    <div className="text-center text-4xl">🏠</div>

                    <h2 className="mt-3 text-center text-lg font-bold text-amber-950">
                      Сначала привяжите помещение
                    </h2>

                    <p className="mt-3 text-center text-sm font-medium text-amber-950">
                      Чтобы бронировать беседку, необходимо указать
                      квартиру или апартамент, в котором вы проживаете.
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

                      {unitType === "flat"
                        ? Array.from(
                            { length: 136 },
                            (_, index) => index + 1
                          ).map((number) => (
                            <option key={number} value={String(number)}>
                              {number}
                            </option>
                          ))
                        : apartmentOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                    </select>

                    <button
                      type="button"
                      onClick={connectUnit}
                      disabled={membershipLoading || !unitNumber}
                      className="mt-5 w-full rounded-xl bg-green-800 py-3 font-bold text-white disabled:bg-slate-400"
                    >
                      {membershipLoading
                        ? "Отправляем..."
                        : "Привязать помещение"}
                    </button>

                    {message && (
                      <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-900">
                        {message}
                      </div>
                    )}
                  </section>
                )}

              {/* Заявка ожидает подтверждения */}
              {!membershipLoading &&
                !membershipError &&
                membership?.status === "pending" && (
                  <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-5">
                    <div className="text-center text-4xl">⏳</div>

                    <h2 className="mt-3 text-center text-lg font-bold text-amber-950">
                      Ожидается подтверждение
                    </h2>

                    <p className="mt-3 text-center text-sm font-medium text-amber-950">
                      Ваша заявка на привязку помещения ещё не подтверждена.
                      Бронирование станет доступно после подтверждения.
                    </p>

                    <Link
                      href="/profile"
                      className="mt-5 block w-full rounded-xl bg-slate-800 py-3 text-center font-bold text-white"
                    >
                      Мой профиль
                    </Link>
                  </div>
                )}

              {/* Календарь только при активной привязке */}
              {!membershipLoading &&
                !membershipError &&
                membership?.status === "active" && (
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

                            <span className="mt-1 block text-lg font-bold">
                              {date.getUTCDate()}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-7">
                      <h2 className="text-lg font-bold text-slate-900">
                        Свободное время
                      </h2>

                      <p className="mt-1 text-sm text-slate-700">
                        Выберите свободную беседку в нужный час
                      </p>

                      {loading && (
                        <p className="mt-3 text-sm text-slate-700">
                          Загружаем занятость беседок...
                        </p>
                      )}

                      {error && (
                        <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-900">
                          {error}
                        </p>
                      )}

                      {!loading && !error && (
                        <div className="mt-4 space-y-3">
                          {Array.from(
                            { length: 13 },
                            (_, index) => index + 10
                          ).map((hour) => {
                            const calendarCancelBooking =
                              bookingToCancel &&
                              cancelSource === "calendar" &&
                              bookingToCancel.booking_date === selectedDate &&
                              hourFromTime(bookingToCancel.start_time) <= hour &&
                              hourFromTime(bookingToCancel.end_time) > hour
                                ? bookingToCancel
                                : null;

                            return (
                              <div
                                key={hour}
                                className="rounded-xl border border-slate-200 bg-slate-50 p-2"
                              >
                                <div className="mb-2 text-center text-sm font-bold text-slate-800">
                                  {String(hour).padStart(2, "0")}:00
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                  {[1, 2].map((gazeboNumber) => {
                                    const booking = getGazeboHourBooking(
                                      gazeboNumber,
                                      hour
                                    );

                                    const block = getGazeboHourBlock(
                                      gazeboNumber,
                                      hour
                                    );

                                    const isBlocked = Boolean(block);
                                    const available = !booking && !block;

                                    const myBooking =
                                      booking !== undefined &&
                                      booking !== null &&
                                      isMyBooking(booking);

                                    const active =
                                      selectedStart === hour &&
                                      selectedGazebo === gazeboNumber;

                                    const isCancelling =
                                      booking !== undefined &&
                                      booking !== null &&
                                      cancellingBookingId === booking.id;

                                    const isAwaitingCancel =
                                      bookingToCancel?.id === booking?.id &&
                                      cancelSource === "calendar";

                                    const canSelectHour = hour <= 21;

                                    return (
                                      <div key={gazeboNumber}>
                                        <button
                                          type="button"
                                          disabled={
                                            (!available && !myBooking) ||
                                            isCancelling ||
                                            cancellingBookingId !== null ||
                                            (!myBooking && !canSelectHour)
                                          }
                                          onClick={() => {
                                            if (booking && myBooking) {
                                              if (isAwaitingCancel) {
                                                setBookingToCancel(null);
                                              } else {
                                                openCancelConfirmation(
                                                  booking,
                                                  "calendar"
                                                );
                                              }
                                              return;
                                            }

                                            if (!available || !canSelectHour) {
                                              return;
                                            }

                                            setBookingToCancel(null);
                                            setSelectedStart(hour);
                                            setSelectedGazebo(gazeboNumber);
                                            setDuration(2);
                                            setUntilEndOfDay(false);
                                            setMessage("");
                                          }}
                                          className={`min-h-16 w-full rounded-lg border px-2 py-3 text-center text-sm font-semibold ${
                                            isBlocked
                                              ? "cursor-not-allowed border-slate-400 bg-slate-300 text-slate-900"
                                              : booking && !myBooking
                                                ? "cursor-not-allowed border-slate-300 bg-slate-300 text-slate-700"
                                                : myBooking
                                                  ? isAwaitingCancel
                                                    ? "border-red-600 bg-red-200 text-red-950 ring-2 ring-red-500"
                                                    : "border-red-300 bg-red-50 text-red-900"
                                                  : !canSelectHour
                                                    ? "cursor-not-allowed border-slate-300 bg-slate-200 text-slate-500"
                                                    : active
                                                      ? "border-green-800 bg-green-800 text-white"
                                                      : "border-green-300 bg-green-50 text-green-950"
                                          }`}
                                        >
                                          <span className="block">
                                            Беседка №{gazeboNumber}
                                          </span>

                                          <span className="mt-1 block text-xs font-medium">
                                            {isCancelling
                                              ? "Отменяем..."
                                              : isBlocked
                                                ? "Закрыто"
                                                : booking
                                                  ? myBooking
                                                    ? isAwaitingCancel
                                                      ? "Подтвердите отмену ниже"
                                                      : "Моя бронь — нажмите для отмены"
                                                    : getBookingLabel(booking)
                                                  : !canSelectHour
                                                    ? "Недоступно"
                                                    : active
                                                      ? "Выбрана"
                                                      : "Свободна"}
                                          </span>

                                          {isBlocked && block?.reason && (
                                            <span className="mt-1 block text-xs font-normal">
                                              {block.reason}
                                            </span>
                                          )}
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>

                                {/* Подтверждение под обеими колонками */}
                                {calendarCancelBooking && (
                                  <div className="mt-2 w-full">
                                    {renderCancelConfirmation(
                                      calendarCancelBooking
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-700">
                      <span className="flex items-center gap-1">
                        <span className="h-3 w-3 rounded bg-green-200" />
                        Свободно
                      </span>

                      <span className="flex items-center gap-1">
                        <span className="h-3 w-3 rounded bg-slate-300" />
                        Занято
                      </span>

                      <span className="flex items-center gap-1">
                        <span className="h-3 w-3 rounded bg-slate-400" />
                        Закрыто
                      </span>

                      <span className="flex items-center gap-1">
                        <span className="h-3 w-3 rounded bg-red-100" />
                        Ваша бронь
                      </span>

                      <span className="flex items-center gap-1">
                        <span className="h-3 w-3 rounded bg-green-800" />
                        Выбрано
                      </span>
                    </div>

                    {selectedStart !== null &&
                      selectedGazebo !== null &&
                      !loading &&
                      !error && (
                        <section className="mt-7 rounded-2xl bg-slate-100 p-4">
                          <h2 className="text-lg font-bold text-slate-900">
                            Продолжительность
                          </h2>

                          <p className="mt-1 text-sm text-slate-700">
                            Выбрана беседка №{selectedGazebo}
                          </p>

                          <p className="mt-2 text-sm text-slate-700">
                            Выберите обычную продолжительность от 2 до 6 часов
                            или забронируйте до конца дня.
                          </p>

                          <div className="mt-3 grid grid-cols-3 gap-2">
                            {Array.from(
                              {
                                length: Math.max(
                                  0,
                                  maxNormalDuration - 1
                                ),
                              },
                              (_, index) => index + 2
                            ).map((hours) => {
                              const available =
                                isSelectedGazeboAvailable(hours);

                              return (
                                <button
                                  key={hours}
                                  type="button"
                                  disabled={!available}
                                  onClick={() => {
                                    setDuration(hours);
                                    setUntilEndOfDay(false);
                                    setMessage("");
                                  }}
                                  className={`rounded-xl border py-3 font-semibold ${
                                    !available
                                      ? "cursor-not-allowed border-slate-300 bg-slate-200 text-slate-600"
                                      : !untilEndOfDay && duration === hours
                                        ? "border-green-800 bg-green-800 text-white"
                                        : "border-slate-300 bg-white text-slate-900"
                                  }`}
                                >
                                  {hours} ч.
                                </button>
                              );
                            })}
                          </div>

                          <button
                            type="button"
                            disabled={
                              !canBookUntilEndOfDay ||
                              !isSelectedGazeboAvailable(
                                selectedStart === null
                                  ? 0
                                  : 23 - selectedStart
                              )
                            }
                            onClick={() => {
                              setUntilEndOfDay(true);
                              setMessage("");
                            }}
                            className={`mt-3 w-full rounded-xl border py-3 font-bold ${
                              !canBookUntilEndOfDay ||
                              !isSelectedGazeboAvailable(
                                selectedStart === null
                                  ? 0
                                  : 23 - selectedStart
                              )
                                ? "cursor-not-allowed border-slate-300 bg-slate-200 text-slate-500"
                                : untilEndOfDay
                                  ? "border-green-800 bg-green-800 text-white"
                                  : "border-green-700 bg-white text-green-900"
                            }`}
                          >
                            До конца дня — до 23:00
                          </button>

                          {untilEndOfDay && (
                            <p className="mt-2 rounded-lg bg-green-100 p-2 text-center text-sm font-medium text-green-900">
                              Выбрано бронирование до 23:00 (
                              {effectiveDuration} ч.)
                            </p>
                          )}

                          <div className="mt-4 rounded-xl bg-white p-3 text-center">
                            <p className="text-sm text-slate-700">
                              Ваше время
                            </p>

                            <p className="mt-1 text-xl font-bold text-green-900">
                              {String(selectedStart).padStart(2, "0")}:00 —{" "}
                              {displayedEndTime}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={confirmBooking}
                            disabled={
                              !isSelectedGazeboAvailable(effectiveDuration) ||
                              effectiveDuration < 2 ||
                              bookingSubmitting
                            }
                            className="mt-4 w-full rounded-xl bg-green-800 py-4 font-bold text-white disabled:bg-slate-400"
                          >
                            {bookingSubmitting
                              ? "Создаём бронирование..."
                              : "Забронировать"}
                          </button>
                        </section>
                      )}

                    {message && (
                      <div className="mt-4 rounded-xl bg-blue-100 p-4 text-sm font-medium text-blue-900">
                        {message}
                      </div>
                    )}

                    <div className="mt-6 rounded-xl bg-green-100 p-4 text-center">
                      <p className="font-semibold text-green-900">
                        Бесплатное бронирование
                      </p>

                      <p className="mt-1 text-sm text-green-900">
                        Ежедневно с 10:00 до 23:00
                      </p>

                      <p className="mt-1 text-xs text-green-900">
                        Обычная бронь — от 2 до 6 часов. Также можно выбрать
                        время до конца дня.
                      </p>
                    </div>
                  </>
                )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
