import { NextRequest, NextResponse } from "next/server";
import { parse, validate } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

const NOTIFICATION_ADMIN_ID = "104613886";

// Отправка уведомления создателю
async function sendAdminNotification(message: string) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    console.error("Не настроен TELEGRAM_BOT_TOKEN");
    return;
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
          chat_id: NOTIFICATION_ADMIN_ID,
          text: message,
          parse_mode: "HTML",
        }),
      }
    );

    const result = await response.json();

    if (!response.ok || !result.ok) {
      console.error("Не удалось отправить уведомление:", result);
    }
  } catch (error) {
    console.error("Ошибка отправки уведомления:", error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const { initData, bookingId } = body;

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

    if (!initData || !bookingId) {
      return NextResponse.json(
        {
          success: false,
          error: "Не указаны данные для отмены бронирования.",
        },
        { status: 400 }
      );
    }

    const parsedBookingId = Number(bookingId);

    if (
      !Number.isSafeInteger(parsedBookingId) ||
      parsedBookingId <= 0
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Некорректный номер бронирования.",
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
          error: "Пользователь не найден.",
        },
        { status: 404 }
      );
    }

    // Получаем информацию о бронировании до отмены
    const { data: booking, error: bookingLookupError } =
      await supabaseAdmin
        .from("bookings")
        .select(
          "id, unit_id, gazebo_number, booking_date, start_time, end_time"
        )
        .eq("id", parsedBookingId)
        .eq("status", "active")
        .maybeSingle();

    if (bookingLookupError || !booking) {
      return NextResponse.json(
        {
          success: false,
          error: "Активное бронирование не найдено.",
        },
        { status: 404 }
      );
    }

    // Отменяем бронирование через защищённую функцию Supabase
    const { data, error: cancelError } =
      await supabaseAdmin.rpc("cancel_gazebo_booking", {
        p_telegram_user_id: telegramId,
        p_booking_id: parsedBookingId,
      });

    if (cancelError) {
      console.error("Ошибка отмены бронирования:", cancelError);

      return NextResponse.json(
        {
          success: false,
          error:
            cancelError.message ||
            "Не удалось отменить бронирование.",
        },
        { status: 400 }
      );
    }

    // Получаем номер помещения
    const { data: unit, error: unitError } =
      await supabaseAdmin
        .from("units")
        .select("unit_type, unit_number")
        .eq("id", booking.unit_id)
        .single();

    if (unitError || !unit) {
      console.error("Не удалось получить помещение:", unitError);
    }

    // Записываем отмену жильца в журнал
    const { error: logError } = await supabaseAdmin
      .from("logs")
      .insert({
        actor_type: "resident",
        telegram_user_id: telegramUser.id,
        unit_id: booking.unit_id,
        action: "booking_cancelled",
        booking_id: booking.id,
        gazebo_number: booking.gazebo_number,
        booking_date: booking.booking_date,
        start_time: booking.start_time,
        end_time: booking.end_time,
        details: {
          source: "resident",
        },
      });

    if (logError) {
      console.error(
        "Ошибка записи отмены бронирования в журнал:",
        logError
      );
    }

    // Формируем уведомление
    const firstName = telegramData.user.first_name || "Не указано";
    const lastName = telegramData.user.last_name || "";
    const username = telegramData.user.username
      ? `@${telegramData.user.username}`
      : "не указан";

    const unitName =
      unit?.unit_type === "flat"
        ? "Квартира"
        : "Апартаменты";

    const message = [
      "❌ <b>БРОНИРОВАНИЕ ОТМЕНЕНО</b>",
      "",
      `👤 Пользователь: ${firstName} ${lastName}`.trim(),
      `🔹 Telegram: ${username}`,
      `🏠 Помещение: ${unit ? `${unitName} №${unit.unit_number}` : "не определено"}`,
      `🌿 Беседка №${booking.gazebo_number}`,
      `📆 Дата: ${booking.booking_date}`,
      `🕒 Время: ${booking.start_time.slice(0, 5)}–${booking.end_time.slice(0, 5)}`,
    ].join("\n");

    // Уведомление не влияет на успешную отмену
    await sendAdminNotification(message);

    return NextResponse.json({
      success: true,
      result: data,
    });
  } catch (error) {
    console.error("Ошибка POST /api/bookings/cancel:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить запрос на отмену бронирования.",
      },
      { status: 401 }
    );
  }
}
