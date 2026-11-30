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

    const {
      initData,
      unitId,
      date,
      time,
      duration,
      gazeboNumber,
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
      parsedDuration < 1 ||
      parsedDuration > 6 ||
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
          error: "Пользователь MAX не найден. Откройте профиль и повторите авторизацию.",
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
          error: "Вы не привязаны к этому помещению или ваша заявка ещё не подтверждена.",
        },
        { status: 403 }
      );
    }

    // Получаем информацию о помещении
    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("unit_type, unit_number")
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

    // Создаём бронирование через защищённую SQL-функцию
    const { data, error: bookingError } = await supabaseAdmin.rpc(
      "create_gazebo_booking_max",
      {
        p_max_user_id: user.id,
        p_unit_id: parsedUnitId,
        p_booking_date: date,
        p_start_time: time,
        p_duration_hours: parsedDuration,
        p_gazebo_number: parsedGazeboNumber,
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
        end_time: bookingResult?.end_time ?? null,
        details: {
          source: "max",
          platform: "max",
          duration_hours: parsedDuration,
        },
      });

    if (logError) {
      console.error(
        "Ошибка записи MAX-бронирования в журнал:",
        logError
      );
    }

    // Формируем уведомление
    const unitName =
      unit.unit_type === "flat" ? "Квартира" : "Апартаменты";

    const firstName = user.first_name || "Не указано";
    const lastName = user.last_name || "";
    const username = user.username
      ? `@${user.username}`
      : "не указан";

    const [hours, minutes] = time.split(":").map(Number);
    const endMinutes = hours * 60 + minutes + parsedDuration * 60;

    const endTime = `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(
      endMinutes % 60
    ).padStart(2, "0")}`;

    const message = [
      "📅 <b>НОВОЕ БРОНИРОВАНИЕ ЧЕРЕЗ MAX!</b>",
      "",
      `👤 Пользователь: ${firstName} ${lastName}`.trim(),
      `🔹 MAX: ${username}`,
      `🏠 Помещение: ${unitName} №${unit.unit_number}`,
      `🌿 Беседка №${parsedGazeboNumber}`,
      `📆 Дата: ${date}`,
      `🕒 Время: ${time}–${endTime}`,
    ].join("\n");

    // Ошибка уведомления не отменяет созданную бронь
    await sendAdminNotification(message);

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
