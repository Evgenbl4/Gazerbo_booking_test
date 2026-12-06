import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function sendTelegramMessage(
  chatId: string | number,
  message: string
): Promise<boolean> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    console.error("Не настроен TELEGRAM_BOT_TOKEN");
    return false;
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chat_id: chatId,
          text: message,
          parse_mode: "HTML",
        }),
      }
    );

    const result = await response.json();

    if (!response.ok || !result.ok) {
      console.error("Не удалось отправить сообщение Telegram:", result);
      return false;
    }

    return true;
  } catch (error) {
    console.error("Ошибка отправки сообщения Telegram:", error);
    return false;
  }
}

async function getAllAdminTelegramIds(): Promise<string[]> {
  try {
    const { data: admins, error: adminsError } = await supabaseAdmin
      .from("admins")
      .select("telegram_user_id");

    if (adminsError) {
      console.error(
        "Ошибка загрузки списка администраторов:",
        adminsError
      );
      return [];
    }

    const telegramUserIds = [
      ...new Set(
        (admins ?? [])
          .map((admin) => admin.telegram_user_id)
          .filter((id): id is number => typeof id === "number")
      ),
    ];

    if (telegramUserIds.length === 0) {
      return [];
    }

    const { data: telegramUsers, error: usersError } =
      await supabaseAdmin
        .from("telegram_users")
        .select("id, telegram_id")
        .in("id", telegramUserIds);

    if (usersError) {
      console.error(
        "Ошибка загрузки Telegram ID администраторов:",
        usersError
      );
      return [];
    }

    return [
      ...new Set(
        (telegramUsers ?? [])
          .map((user) => String(user.telegram_id))
          .filter((id) => id.length > 0)
      ),
    ];
  } catch (error) {
    console.error("Ошибка получения администраторов:", error);
    return [];
  }
}

async function sendAdminNotifications(message: string) {
  const adminTelegramIds = await getAllAdminTelegramIds();

  if (adminTelegramIds.length === 0) {
    console.error("Не найдены Telegram ID администраторов");
    return;
  }

  const results = await Promise.allSettled(
    adminTelegramIds.map((telegramId) =>
      sendTelegramMessage(telegramId, message)
    )
  );

  results.forEach((result, index) => {
    if (
      result.status === "rejected" ||
      (result.status === "fulfilled" && !result.value)
    ) {
      console.error(
        `Не удалось уведомить администратора ${adminTelegramIds[index]}`
      );
    }
  });
}

async function sendMaxMessage(
  maxUserId: string,
  message: string
): Promise<boolean> {
  const botToken = process.env.MAX_BOT_TOKEN;

  if (!botToken) {
    console.error("Не настроен MAX_BOT_TOKEN");
    return false;
  }

  try {
    const response = await fetch(
      `https://platform-api2.max.ru/messages?user_id=${encodeURIComponent(maxUserId)}`,
      {
        method: "POST",
        headers: {
          Authorization: botToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: message,
        }),
      }
    );

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      console.error("Не удалось отправить сообщение MAX:", {
        status: response.status,
        result,
      });
      return false;
    }

    return true;
  } catch (error) {
    console.error("Ошибка отправки сообщения MAX:", error);
    return false;
  }
}

async function sendAccessInformation(
  maxUserId: string,
  bookingDate: string,
  startTime: string,
  endTime: string,
  gazeboNumber: number
) {
  try {
    const { data: settings, error } = await supabaseAdmin
      .from("gazebo_access_settings")
      .select("access_code, instruction")
      .eq("id", 1)
      .single();

    if (error || !settings) {
      console.error("Не удалось загрузить настройки доступа:", error);
      return;
    }

    if (!settings.access_code) {
      console.error(
        "Код доступа не настроен. Сообщение жильцу MAX не отправлено."
      );
      return;
    }

    const [year, month, day] = bookingDate.split("-");
    const formattedDate = `${day}.${month}.${year.slice(-2)}`;

    const formattedStartTime = startTime.replace(":", ".");
    const formattedEndTime = endTime.replace(":", ".");

    const instruction = settings.instruction?.trim();

    const message = [
      "✅ ВАШЕ БРОНИРОВАНИЕ ПОДТВЕРЖДЕНО!",
      "",
      `🌿 Беседка №${gazeboNumber}`,
      `📅 Дата: ${formattedDate}`,
      `🕒 Время: ${formattedStartTime}–${formattedEndTime}`,
      "",
      "🔐 КОД ДОСТУПА:",
      settings.access_code,
      "",
      instruction
        ? `ИНСТРУКЦИЯ ДЛЯ ЖИЛЬЦОВ:\n${instruction}`
        : "",
      "",
      "Желаем приятного отдыха! 🌿",
    ]
      .filter((line) => line !== "")
      .join("\n");

    await sendMaxMessage(maxUserId, message);
  } catch (error) {
    console.error(
      "Ошибка отправки информации о доступе жильцу MAX:",
      error
    );
  }
}

function formatTime(value: string): string {
  return value.slice(0, 5);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const {
      initData,
      unitId,
      date,
      time,
      duration,
      gazeboNumber,
      untilEndOfDay,
    } = body ?? {};

    if (!initData || typeof initData !== "string") {
      return NextResponse.json(
        {
          success: false,
          error: "Отсутствуют данные авторизации MAX.",
        },
        { status: 400 }
      );
    }

    if (typeof untilEndOfDay !== "boolean") {
      return NextResponse.json(
        {
          success: false,
          error: "Не указан режим продолжительности бронирования.",
        },
        { status: 400 }
      );
    }

    const parsedUnitId = Number(unitId);
    const parsedDuration = Number(duration);
    const parsedGazeboNumber = Number(gazeboNumber);

    if (
      !Number.isSafeInteger(parsedUnitId) ||
      parsedUnitId <= 0 ||
      typeof date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof time !== "string" ||
      !/^\d{2}:\d{2}$/.test(time) ||
      !Number.isInteger(parsedDuration) ||
      ![1, 2].includes(parsedGazeboNumber)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Некорректные данные бронирования.",
        },
        { status: 400 }
      );
    }

    const [startHour, startMinute] = time.split(":").map(Number);

    const allowedStartHours = [10, 12, 14, 16, 18, 20];

    if (
      !Number.isInteger(startHour) ||
      !Number.isInteger(startMinute) ||
      !allowedStartHours.includes(startHour) ||
      startMinute !== 0
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Время начала должно быть одним из доступных: 10:00, 12:00, 14:00, 16:00, 18:00 или 20:00.",
        },
        { status: 400 }
      );
    }

    let actualDuration: number;
    let calculatedEndTime: string;

    if (untilEndOfDay) {
      actualDuration = 23 - startHour;

      if (actualDuration < 2) {
        return NextResponse.json(
          {
            success: false,
            error: "До конца дня должно оставаться не менее 2 часов.",
          },
          { status: 400 }
        );
      }

      if (parsedDuration !== actualDuration) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Некорректная продолжительность бронирования до конца дня.",
          },
          { status: 400 }
        );
      }

      calculatedEndTime = "23:00";
    } else {
      if (![2, 4, 6].includes(parsedDuration)) {
        return NextResponse.json(
          {
            success: false,
            error: "Длительность должна составлять 2, 4 или 6 часов.",
          },
          { status: 400 }
        );
      }

      actualDuration = parsedDuration;

      const endHour = startHour + actualDuration;

      if (endHour > 23) {
        return NextResponse.json(
          {
            success: false,
            error: "Бронь должна завершаться не позже 23:00.",
          },
          { status: 400 }
        );
      }

      calculatedEndTime = `${String(endHour).padStart(2, "0")}:00`;
    }

    // Проверяем подлинность данных MAX
    const maxUser = validateMaxInitData(initData);

    // Находим пользователя MAX в базе
    const { data: user, error: userError } = await supabaseAdmin
      .from("max_users")
      .select("id, max_id, username, first_name, last_name")
      .eq("max_id", String(maxUser.id))
      .maybeSingle();

    if (userError) {
      console.error("Ошибка поиска пользователя MAX:", userError);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось получить данные пользователя MAX.",
        },
        { status: 500 }
      );
    }

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Пользователь MAX не найден. Откройте профиль и повторите авторизацию.",
        },
        { status: 404 }
      );
    }

    // Проверяем активную привязку пользователя к помещению
    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("max_unit_members")
        .select("id")
        .eq("max_user_id", user.id)
        .eq("unit_id", parsedUnitId)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      console.error("Ошибка проверки привязки MAX:", membershipError);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить привязку к помещению.",
        },
        { status: 500 }
      );
    }

    if (!membership) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Вы не привязаны к этому помещению или ваша заявка ещё не подтверждена.",
        },
        { status: 403 }
      );
    }

    // Получаем информацию о помещении
    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("unit_type, unit_number, unit_letter")
      .eq("id", parsedUnitId)
      .single();

    if (unitError || !unit) {
      console.error("Ошибка получения помещения:", unitError);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось определить помещение.",
        },
        { status: 500 }
      );
    }

    // Создаём бронирование через SQL-функцию
    const { data, error: bookingError } = await supabaseAdmin.rpc(
      "create_gazebo_booking_max_v2",
      {
        p_max_user_id: user.id,
        p_unit_id: parsedUnitId,
        p_booking_date: date,
        p_start_time: time,
        p_duration_hours: actualDuration,
        p_gazebo_number: parsedGazeboNumber,
        p_until_end_of_day: untilEndOfDay,
      }
    );

    if (bookingError) {
      console.error("Ошибка создания MAX-бронирования:", bookingError);

      return NextResponse.json(
        {
          success: false,
          error:
            bookingError.message ||
            "Не удалось создать бронирование.",
        },
        { status: 400 }
      );
    }

    // Обрабатываем результат SQL-функции
    const bookingResult =
      typeof data === "string" ? JSON.parse(data) : data;

    const endTime = bookingResult?.end_time
      ? formatTime(bookingResult.end_time)
      : calculatedEndTime;

    // Записываем создание бронирования в общий журнал
    const { error: logError } = await supabaseAdmin
      .from("logs")
      .insert({
        actor_type: "resident",
        max_user_id: user.id,
        unit_id: parsedUnitId,
        action: "booking_created",
        booking_id: bookingResult?.booking_id ?? null,
        gazebo_number: parsedGazeboNumber,
        booking_date: date,
        start_time: time,
        end_time: endTime,
        details: {
          source: "max",
          platform: "max",
          duration_hours: actualDuration,
          until_end_of_day: untilEndOfDay,
        },
      });

    if (logError) {
      console.error(
        "Ошибка записи MAX-бронирования в журнал:",
        logError
      );
    }

    // Формируем данные помещения и пользователя
    const unitName =
      unit.unit_type === "flat" ? "Квартира" : "Апартаменты";

    const unitLabel = `${unitName} №${unit.unit_number}${unit.unit_letter || ""}`;

    const firstName = user.first_name || "Не указано";
    const lastName = user.last_name || "";
    const username = user.username
      ? `@${user.username}`
      : "не указан";

    // Подготавливаем уведомление администраторам
    const adminMessage = [
      "📅 <b>НОВОЕ БРОНИРОВАНИЕ ЧЕРЕЗ MAX!</b>",
      "",
      `👤 Пользователь: ${escapeHtml(
        `${firstName} ${lastName}`.trim()
      )}`,
      `🔹 MAX: ${escapeHtml(username)}`,
      `🏠 Помещение: ${escapeHtml(unitLabel)}`,
      `🌿 Беседка №${parsedGazeboNumber}`,
      `📆 Дата: ${date}`,
      `🕒 Время: ${time}–${endTime}`,
      `⏱ Продолжительность: ${actualDuration} ч.`,
      untilEndOfDay ? "🌙 Режим: До конца дня" : "",
    ]
      .filter(Boolean)
      .join("\n");

    // Уведомления отправляются независимо от создания брони
    await Promise.allSettled([
      sendAccessInformation(
        String(user.max_id),
        date,
        time,
        endTime,
        parsedGazeboNumber
      ),
      sendAdminNotifications(adminMessage),
    ]);

    return NextResponse.json({
      success: true,
      result: data,
    });
  } catch (error) {
    console.error("Ошибка POST /api/max/bookings:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить запрос на бронирование MAX.",
      },
      { status: 401 }
    );
  }
}

