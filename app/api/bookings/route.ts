import { NextRequest, NextResponse } from "next/server";
import { parse, validate } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";
import { checkTelegramGroupMembership } from "@/app/lib/telegram-group";

// Безопасное экранирование текста для HTML-сообщений Telegram
function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Отправка сообщения через Telegram Bot API
async function sendTelegramMessage(
  chatId: string | number,
  message: string
) {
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
      console.error(
        `Не удалось отправить сообщение Telegram пользователю ${chatId}:`,
        result
      );
      return false;
    }

    return true;
  } catch (error) {
    console.error(
      `Ошибка отправки сообщения Telegram пользователю ${chatId}:`,
      error
    );
    return false;
  }
}

// Получение Telegram ID всех администраторов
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

// Уведомление всем администраторам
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

// Отправка кода доступа, инструкции и информации о бронировании жильцу
async function sendAccessInformation(
  telegramId: string,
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
        "Код доступа не настроен. Сообщение жильцу не отправлено."
      );
      return;
    }

    const [year, month, day] = bookingDate.split("-");
    const formattedDate = `${day}.${month}.${year.slice(-2)}`;

    const formattedStartTime = startTime.replace(":", ".");
    const formattedEndTime = endTime.replace(":", ".");

    const instruction = settings.instruction?.trim();

    const message = [
      "✅ <b>Ваше бронирование подтверждено!</b>",
      "",
      `🌿 <b>Беседка №${gazeboNumber}</b>`,
      `📅 <b>Дата:</b> ${formattedDate}`,
      `🕒 <b>Время:</b> ${formattedStartTime}–${formattedEndTime}`,
      "",
      "🔐 <b>Код доступа:</b>",
      `<code>${escapeHtml(settings.access_code)}</code>`,
      "",
      instruction
        ? `<b>Инструкция для жильцов:</b>\n${escapeHtml(instruction)}`
        : "",
      "",
      "Желаем приятного отдыха! 🌿",
    ]
      .filter((line) => line !== "")
      .join("\n");

    await sendTelegramMessage(telegramId, message);
  } catch (error) {
    console.error(
      "Ошибка отправки информации о доступе жильцу:",
      error
    );
  }
}

// Форматирование времени из ответа базы данных
function formatTime(value: string): string {
  return value.slice(0, 5);
}

// Получение бронирований и закрытий для календаря
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const from = searchParams.get("from");
    const to = searchParams.get("to");

    if (!from || !to) {
      return NextResponse.json(
        {
          success: false,
          error: "Не указан период календаря.",
        },
        { status: 400 }
      );
    }

    const { data: bookings, error: bookingsError } =
      await supabaseAdmin
        .from("bookings")
        .select(
          "id, booking_date, start_time, end_time, gazebo_number, unit_id"
        )
        .eq("status", "active")
        .gte("booking_date", from)
        .lte("booking_date", to)
        .order("booking_date", { ascending: true })
        .order("start_time", { ascending: true });

    if (bookingsError) {
      console.error("Ошибка загрузки бронирований:", bookingsError);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось загрузить бронирования.",
        },
        { status: 500 }
      );
    }

    const { data: blocks, error: blocksError } =
      await supabaseAdmin
        .from("gazebo_blocks")
        .select(
          "id, gazebo_number, booking_date, start_time, end_time, reason"
        )
        .gte("booking_date", from)
        .lte("booking_date", to)
        .order("booking_date", { ascending: true })
        .order("start_time", { ascending: true });

    if (blocksError) {
      console.error("Ошибка загрузки закрытий:", blocksError);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось загрузить информацию о закрытиях беседок.",
        },
        { status: 500 }
      );
    }

    const unitIds = [
      ...new Set((bookings ?? []).map((booking) => booking.unit_id)),
    ];

    let units: {
      id: number;
      unit_type: "flat" | "apartment";
      unit_number: number;
      unit_letter: string;
    }[] = [];

    if (unitIds.length > 0) {
      const { data: unitsData, error: unitsError } =
        await supabaseAdmin
          .from("units")
          .select("id, unit_type, unit_number, unit_letter")
          .in("id", unitIds);

      if (unitsError) {
        console.error("Ошибка загрузки помещений:", unitsError);

        return NextResponse.json(
          {
            success: false,
            error: "Не удалось загрузить информацию о помещениях.",
          },
          { status: 500 }
        );
      }

      units = unitsData ?? [];
    }

    const result = (bookings ?? []).map((booking) => {
      const unit = units.find(
        (item) => item.id === booking.unit_id
      );

      return {
        id: booking.id,
        booking_date: booking.booking_date,
        start_time: booking.start_time,
        end_time: booking.end_time,
        gazebo_number: booking.gazebo_number,
        unit_type: unit?.unit_type ?? null,
        unit_number: unit?.unit_number ?? null,
        unit_letter: unit?.unit_letter ?? "",
      };
    });

    return NextResponse.json({
      success: true,
      bookings: result,
      blocks: blocks ?? [],
    });
  } catch (error) {
    console.error("Ошибка GET /api/bookings:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось загрузить данные календаря.",
      },
      { status: 500 }
    );
  }
}

// Создание бронирования
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const {
      initData,
      bookingDate,
      startTime,
      durationHours,
      gazeboNumber,
      untilEndOfDay,
    } = body;

    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken) {
      return NextResponse.json(
        {
          success: false,
          error: "Не настроен Telegram Bot Token.",
        },
        { status: 500 }
      );
    }

    if (
      !initData ||
      !bookingDate ||
      !startTime ||
      durationHours === undefined ||
      gazeboNumber === undefined ||
      typeof untilEndOfDay !== "boolean"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Не заполнены обязательные данные.",
        },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) {
      return NextResponse.json(
        {
          success: false,
          error: "Некорректная дата.",
        },
        { status: 400 }
      );
    }

    if (!/^\d{2}:\d{2}$/.test(startTime)) {
      return NextResponse.json(
        {
          success: false,
          error: "Некорректное время.",
        },
        { status: 400 }
      );
    }

    const [startHour, startMinute] = startTime.split(":").map(Number);

    // Разрешённое время начала: только с шагом 2 часа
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
            "Время начала должно быть 10:00, 12:00, 14:00, 16:00, 18:00 или 20:00.",
        },
        { status: 400 }
      );
    }

    if (!Number.isInteger(durationHours)) {
      return NextResponse.json(
        {
          success: false,
          error: "Некорректная продолжительность бронирования.",
        },
        { status: 400 }
      );
    }

    let actualDurationHours: number;
    let endTime: string;

    if (untilEndOfDay) {
      actualDurationHours = 23 - startHour;

      if (actualDurationHours < 2) {
        return NextResponse.json(
          {
            success: false,
            error: "До конца дня должно оставаться не менее 2 часов.",
          },
          { status: 400 }
        );
      }

      if (durationHours !== actualDurationHours) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Некорректная продолжительность бронирования до конца дня.",
          },
          { status: 400 }
        );
      }

      endTime = "23:00";
    } else {
      // Обычное бронирование: строго 2, 4 или 6 часов
      if (![2, 4, 6].includes(durationHours)) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Продолжительность обычного бронирования может составлять только 2, 4 или 6 часов.",
          },
          { status: 400 }
        );
      }

      actualDurationHours = durationHours;

      const endHour = startHour + actualDurationHours;

      if (endHour > 23) {
        return NextResponse.json(
          {
            success: false,
            error: "Бронь должна завершаться не позже 23:00.",
          },
          { status: 400 }
        );
      }

      endTime = `${String(endHour).padStart(2, "0")}:00`;
    }

    if (
      !Number.isInteger(gazeboNumber) ||
      ![1, 2].includes(gazeboNumber)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Выберите беседку №1 или №2.",
        },
        { status: 400 }
      );
    }

    // Проверяем подлинность данных Telegram
    validate(initData, botToken, {
      expiresIn: 3600,
    });

    const telegramData = parse(initData);

    if (!telegramData.user) {
      return NextResponse.json(
        {
          success: false,
          error: "Не удалось определить пользователя Telegram.",
        },
        { status: 401 }
      );
    }

    // Проверяем членство в общей группе жильцов
    let isGroupMember: boolean;

    try {
      isGroupMember = await checkTelegramGroupMembership(
        telegramData.user.id
      );
    } catch (error) {
      console.error("Ошибка проверки членства в группе:", error);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить участие в группе. Попробуйте позже.",
        },
        { status: 503 }
      );
    }

    if (!isGroupMember) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Доступ к бронированию есть только у участников группы жильцов.",
          code: "GROUP_MEMBERSHIP_REQUIRED",
        },
        { status: 403 }
      );
    }

    const telegramId = String(telegramData.user.id);

    // Находим пользователя в базе
    const { data: telegramUser, error: userError } =
      await supabaseAdmin
        .from("telegram_users")
        .select("id")
        .eq("telegram_id", telegramId)
        .maybeSingle();

    if (userError || !telegramUser) {
      return NextResponse.json(
        {
          success: false,
          error: "Пользователь не найден. Откройте приложение заново.",
        },
        { status: 404 }
      );
    }

    // Проверяем активную привязку помещения
    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("unit_members")
        .select("unit_id")
        .eq("telegram_user_id", telegramUser.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError || !membership) {
      return NextResponse.json(
        {
          success: false,
          error: "Сначала привяжите помещение в своём профиле.",
        },
        { status: 403 }
      );
    }

    // Получаем информацию о помещении
    const { data: unit, error: unitError } =
      await supabaseAdmin
        .from("units")
        .select("unit_type, unit_number, unit_letter")
        .eq("id", membership.unit_id)
        .single();

    if (unitError || !unit) {
      return NextResponse.json(
        {
          success: false,
          error: "Не удалось определить номер помещения.",
        },
        { status: 500 }
      );
    }

    // Создаём бронирование через Supabase RPC
    const { data, error: bookingError } =
      await supabaseAdmin.rpc("create_gazebo_booking_v2", {
        p_telegram_user_id: telegramId,
        p_unit_id: membership.unit_id,
        p_booking_date: bookingDate,
        p_start_time: startTime,
        p_duration_hours: actualDurationHours,
        p_gazebo_number: gazeboNumber,
        p_until_end_of_day: untilEndOfDay,
      });

    if (bookingError) {
      console.error("Ошибка создания бронирования:", bookingError);

      return NextResponse.json(
        {
          success: false,
          error:
            bookingError.message ||
            "Не удалось создать бронирование. Проверьте выбранное время и ограничения.",
        },
        { status: 400 }
      );
    }

    const confirmedEndTime =
      data?.end_time
        ? formatTime(data.end_time)
        : endTime;

    const unitName =
      unit.unit_type === "flat" ? "Квартира" : "Апартаменты";

    const unitLabel = `${unitName} №${unit.unit_number}${unit.unit_letter || ""}`;

    const firstName = telegramData.user.first_name || "Не указано";
    const lastName = telegramData.user.last_name || "";
    const username = telegramData.user.username
      ? `@${telegramData.user.username}`
      : "не указан";

    // Подготавливаем уведомление администраторам
    const adminMessage = [
      "📅 <b>НОВОЕ БРОНИРОВАНИЕ!</b>",
      "",
      `👤 Пользователь: ${escapeHtml(
        `${firstName} ${lastName}`.trim()
      )}`,
      `🔹 Telegram: ${escapeHtml(username)}`,
      `🏠 Помещение: ${escapeHtml(unitLabel)}`,
      `🌿 Беседка №${gazeboNumber}`,
      `📆 Дата: ${bookingDate}`,
      `🕒 Время: ${startTime}–${confirmedEndTime}`,
      `⏱ Продолжительность: ${actualDurationHours} ч.`,
      untilEndOfDay ? "🌙 Режим: До конца дня" : "",
    ]
      .filter(Boolean)
      .join("\n");

    // Уведомления не должны влиять на успешное создание брони
    await Promise.allSettled([
      sendAccessInformation(
        telegramId,
        bookingDate,
        startTime,
        confirmedEndTime,
        gazeboNumber
      ),
      sendAdminNotifications(adminMessage),
    ]);

    return NextResponse.json({
      success: true,
      booking: data,
    });
  } catch (error) {
    console.error("Ошибка POST /api/bookings:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить запрос или создать бронирование.",
      },
      { status: 401 }
    );
  }
}
