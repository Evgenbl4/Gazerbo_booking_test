import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

const NOTIFICATION_ADMIN_ID = "104613886";

// Отправка уведомления создателю в Telegram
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

    const { initData, bookingId } = body ?? {};

    if (!initData || typeof initData !== "string" || !bookingId) {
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

    // Проверяем подлинность данных MAX
    const maxUser = validateMaxInitData(initData);

    // Находим пользователя MAX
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
          error: "Пользователь MAX не найден.",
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

    if (bookingLookupError) {
      console.error(
        "Ошибка поиска бронирования MAX:",
        bookingLookupError
      );

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось получить информацию о бронировании.",
        },
        { status: 500 }
      );
    }

    if (!booking) {
      return NextResponse.json(
        {
          success: false,
          error: "Активное бронирование не найдено.",
        },
        { status: 404 }
      );
    }

    // SQL-функция проверяет право MAX-пользователя на отмену
    const { data, error: cancelError } = await supabaseAdmin.rpc(
      "cancel_gazebo_booking_max",
      {
        p_max_user_id: user.id,
        p_booking_id: parsedBookingId,
      }
    );

    if (cancelError) {
      console.error(
        "Ошибка отмены MAX-бронирования:",
        cancelError
      );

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

    // Получаем информацию о помещении
    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("unit_type, unit_number")
      .eq("id", booking.unit_id)
      .single();

    if (unitError || !unit) {
      console.error("Ошибка получения помещения:", unitError);
    }

    // Записываем отмену в общий журнал
    const { error: logError } = await supabaseAdmin
      .from("logs")
      .insert({
        actor_type: "resident",
        max_user_id: user.id,
        unit_id: booking.unit_id,
        action: "booking_cancelled",
        booking_id: booking.id,
        gazebo_number: booking.gazebo_number,
        booking_date: booking.booking_date,
        start_time: booking.start_time,
        end_time: booking.end_time,
        details: {
          source: "resident",
          platform: "max",
        },
      });

    if (logError) {
      console.error(
        "Ошибка записи отмены MAX-бронирования в журнал:",
        logError
      );
    }

    // Формируем уведомление
    const unitName =
      unit?.unit_type === "flat"
        ? "Квартира"
        : "Апартаменты";

    const firstName = user.first_name || "Не указано";
    const lastName = user.last_name || "";
    const username = user.username
      ? `@${user.username}`
      : "не указан";

    const message = [
      "❌ <b>БРОНИРОВАНИЕ ОТМЕНЕНО ЧЕРЕЗ MAX</b>",
      "",
      `👤 Пользователь: ${firstName} ${lastName}`.trim(),
      `🔹 MAX ID: ${user.max_id}`,
      `🔹 MAX: ${username}`,
      `🏠 Помещение: ${
        unit
          ? `${unitName} №${unit.unit_number}`
          : "не определено"
      }`,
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
    console.error(
      "Ошибка POST /api/max/bookings/cancel:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить запрос на отмену бронирования MAX.",
      },
      { status: 401 }
    );
  }
}
