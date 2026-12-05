import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

async function checkAdmin(initData: string) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    throw new Error("Не настроен токен Telegram");
  }

  try {
    validate(initData, botToken, { expiresIn: 3600 });
  } catch (error) {
    console.error("Ошибка проверки Telegram initData:", error);
    return null;
  }

  const telegramData = parse(initData);
  const telegramId = telegramData.user?.id;

  if (!telegramId) {
    return null;
  }

  const { data: telegramUser, error: userError } = await supabaseAdmin
    .from("telegram_users")
    .select("id")
    .eq("telegram_id", telegramId)
    .maybeSingle();

  if (userError || !telegramUser) {
    console.error("Ошибка поиска пользователя Telegram:", userError);
    return null;
  }

  const { data: admin, error: adminError } = await supabaseAdmin
    .from("admins")
    .select("id, telegram_user_id")
    .eq("telegram_user_id", telegramUser.id)
    .maybeSingle();

  if (adminError || !admin) {
    console.error("Пользователь не найден среди администраторов:", adminError);
    return null;
  }

  return admin;
}

// Получение текущей даты и времени по Москве
function getMoscowDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return {
    today: `${get("year")}-${get("month")}-${get("day")}`,
    nowTime: `${get("hour")}:${get("minute")}`,
  };
}

type ChannelResult = {
  sent: number;
  failed: number;
  error?: string;
};

// Отправка сообщения пользователю Telegram
async function sendTelegramMessage(
  telegramId: number | string,
  message: string
) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    throw new Error("Не настроен токен Telegram");
  }

  const response = await fetch(
    `https://api.telegram.org/bot${botToken}/sendMessage`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        chat_id: String(telegramId),
        text: message,
      }),
    }
  );

  const result = await response.json().catch(() => null);

  if (!response.ok || result?.ok === false) {
    throw new Error("Telegram не принял сообщение");
  }
}

// Отправка сообщения пользователю MAX
async function sendMaxMessage(maxId: string, message: string) {
  const maxToken = process.env.MAX_BOT_TOKEN;

  if (!maxToken) {
    throw new Error("Не настроен токен MAX");
  }

  const response = await fetch(
    `https://platform-api2.max.ru/messages?user_id=${encodeURIComponent(maxId)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: maxToken,
      },
      body: JSON.stringify({ text: message }),
    }
  );

  if (!response.ok) {
    throw new Error("MAX не принял сообщение");
  }
}

// Рассылка в Telegram участникам помещений с активными бронями
async function notifyTelegram(
  unitIds: number[],
  message: string
): Promise<ChannelResult> {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken) {
      throw new Error("Не настроен токен Telegram");
    }

    const { data: members, error: membersError } = await supabaseAdmin
      .from("unit_members")
      .select("telegram_user_id")
      .eq("status", "active")
      .in("unit_id", unitIds);

    if (membersError) {
      throw membersError;
    }

    const userIds = [
      ...new Set(
        (members ?? [])
          .map((member) => member.telegram_user_id)
          .filter((id): id is number => id !== null && id !== undefined)
      ),
    ];

    if (userIds.length === 0) {
      return { sent: 0, failed: 0 };
    }

    const { data: users, error: usersError } = await supabaseAdmin
      .from("telegram_users")
      .select("telegram_id")
      .in("id", userIds);

    if (usersError) {
      throw usersError;
    }

    const telegramIds = [
      ...new Set(
        (users ?? [])
          .map((user) => user.telegram_id)
          .filter((id): id is number => id !== null && id !== undefined)
      ),
    ];

    const results = await Promise.allSettled(
      telegramIds.map((id) => sendTelegramMessage(id, message))
    );

    const sent = results.filter(
      (result) => result.status === "fulfilled"
    ).length;

    return {
      sent,
      failed: results.length - sent,
    };
  } catch (error) {
    console.error("Ошибка подготовки рассылки Telegram:", error);

    return {
      sent: 0,
      failed: 0,
      error: "Не удалось подготовить рассылку Telegram",
    };
  }
}

// Рассылка в MAX участникам помещений с активными бронями
async function notifyMax(
  unitIds: number[],
  message: string
): Promise<ChannelResult> {
  try {
    const maxToken = process.env.MAX_BOT_TOKEN;

    if (!maxToken) {
      throw new Error("Не настроен токен MAX");
    }

    const { data: members, error: membersError } = await supabaseAdmin
      .from("max_unit_members")
      .select("max_user_id")
      .eq("status", "active")
      .in("unit_id", unitIds);

    if (membersError) {
      throw membersError;
    }

    const userIds = [
      ...new Set(
        (members ?? [])
          .map((member) => member.max_user_id)
          .filter((id): id is number => id !== null && id !== undefined)
      ),
    ];

    if (userIds.length === 0) {
      return { sent: 0, failed: 0 };
    }

    const { data: users, error: usersError } = await supabaseAdmin
      .from("max_users")
      .select("max_id")
      .in("id", userIds);

    if (usersError) {
      throw usersError;
    }

    const maxIds = [
      ...new Set(
        (users ?? [])
          .map((user) => user.max_id)
          .filter((id): id is string => Boolean(id))
      ),
    ];

    const results = await Promise.allSettled(
      maxIds.map((id) => sendMaxMessage(id, message))
    );

    const sent = results.filter(
      (result) => result.status === "fulfilled"
    ).length;

    return {
      sent,
      failed: results.length - sent,
    };
  } catch (error) {
    console.error("Ошибка подготовки рассылки MAX:", error);

    return {
      sent: 0,
      failed: 0,
      error: "Не удалось подготовить рассылку MAX",
    };
  }
}

// Поиск активных броней и отправка нового кода
async function sendAccessCodeNotifications(
  accessCode: string,
  instruction: string
) {
  const { today, nowTime } = getMoscowDateTime();

  const { data: bookings, error: bookingsError } = await supabaseAdmin
    .from("bookings")
    .select("unit_id, booking_date, end_time")
    .eq("status", "active")
    .gte("booking_date", today);

  if (bookingsError) {
    console.error("Ошибка поиска активных бронирований:", bookingsError);

    return {
      success: false,
      error: "Не удалось получить список активных бронирований",
      telegram: { sent: 0, failed: 0 },
      max: { sent: 0, failed: 0 },
    };
  }

  // Оставляем будущие брони и сегодняшние, которые ещё не закончились
  const activeBookings = (bookings ?? []).filter((booking) => {
    const bookingDate = String(booking.booking_date);
    const endTime = String(booking.end_time).slice(0, 5);

    return (
      bookingDate > today ||
      (bookingDate === today && endTime > nowTime)
    );
  });

  const unitIds = [
    ...new Set(
      activeBookings
        .map((booking) => booking.unit_id)
        .filter((id): id is number => id !== null && id !== undefined)
    ),
  ];

  if (unitIds.length === 0) {
    return {
      success: true,
      activeUnits: 0,
      telegram: { sent: 0, failed: 0 },
      max: { sent: 0, failed: 0 },
    };
  }

  const message = instruction.trim()
    ? `🔐 Код доступа к беседкам изменён.

Новый код: ${accessCode}

Инструкция:
${instruction.trim()}`
    : `🔐 Код доступа к беседкам изменён.

Новый код: ${accessCode}`;

  const [telegram, max] = await Promise.all([
    notifyTelegram(unitIds, message),
    notifyMax(unitIds, message),
  ]);

  return {
    success:
      !telegram.error &&
      !max.error &&
      telegram.failed === 0 &&
      max.failed === 0,
    activeUnits: unitIds.length,
    telegram,
    max,
  };
}

// Получение текущих настроек доступа
export async function GET(request: NextRequest) {
  try {
    const initData = request.headers.get("x-telegram-init-data");

    if (!initData) {
      return NextResponse.json(
        {
          success: false,
          error: "Не переданы данные Telegram",
        },
        { status: 401 }
      );
    }

    const admin = await checkAdmin(initData);

    if (!admin) {
      return NextResponse.json(
        {
          success: false,
          error: "Нет прав администратора или истекла авторизация Telegram",
        },
        { status: 403 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("gazebo_access_settings")
      .select("access_code, instruction, updated_at")
      .eq("id", 1)
      .single();

    if (error) {
      console.error("Ошибка загрузки настроек доступа:", error);
      throw error;
    }

    return NextResponse.json({
      success: true,
      settings: data,
    });
  } catch (error) {
    console.error("Ошибка GET access-settings:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось загрузить настройки доступа",
      },
      { status: 500 }
    );
  }
}

// Изменение кода и инструкции
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const { initData, accessCode, instruction } = body ?? {};

    if (
      typeof initData !== "string" ||
      !initData ||
      typeof accessCode !== "string" ||
      !/^\d{4}$/.test(accessCode) ||
      typeof instruction !== "string" ||
      instruction.length > 5000
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Укажите код из четырёх цифр и инструкцию не длиннее 5000 символов.",
        },
        { status: 400 }
      );
    }

    const admin = await checkAdmin(initData);

    if (!admin) {
      return NextResponse.json(
        {
          success: false,
          error: "Нет прав администратора или истекла авторизация Telegram",
        },
        { status: 403 }
      );
    }

    // Сначала узнаём предыдущий код
    const { data: currentSettings, error: currentError } =
      await supabaseAdmin
        .from("gazebo_access_settings")
        .select("access_code")
        .eq("id", 1)
        .single();

    if (currentError) {
      console.error("Ошибка чтения текущего кода доступа:", currentError);
      throw currentError;
    }

    const codeChanged = currentSettings.access_code !== accessCode;

    // Сохраняем настройки
    const { data, error } = await supabaseAdmin
      .from("gazebo_access_settings")
      .update({
        access_code: accessCode,
        instruction: instruction.trim(),
        updated_at: new Date().toISOString(),
        updated_by_telegram_user_id: admin.telegram_user_id,
      })
      .eq("id", 1)
      .select("access_code, instruction, updated_at")
      .single();

    if (error) {
      console.error("Ошибка сохранения настроек доступа:", error);
      throw error;
    }

    // Рассылка только при фактическом изменении кода
    let notifications;

    if (codeChanged) {
      try {
        notifications = await sendAccessCodeNotifications(
          data.access_code,
          data.instruction
        );
      } catch (notificationError) {
        console.error(
          "Не удалось выполнить рассылку нового кода:",
          notificationError
        );

        notifications = {
          success: false,
          error: "Код сохранён, но подготовить рассылку не удалось",
          telegram: { sent: 0, failed: 0 },
          max: { sent: 0, failed: 0 },
        };
      }
    } else {
      notifications = {
        success: true,
        skipped: true,
        reason: "code_unchanged",
        telegram: { sent: 0, failed: 0 },
        max: { sent: 0, failed: 0 },
      };
    }

    return NextResponse.json({
      success: true,
      message: "Настройки доступа сохранены",
      settings: data,
      codeChanged,
      notifications,
    });
  } catch (error) {
    console.error("Ошибка POST access-settings:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось сохранить настройки доступа",
      },
      { status: 500 }
    );
  }
}
