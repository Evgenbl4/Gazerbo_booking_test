import { NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

export const runtime = "nodejs";

// Загрузка занятости беседок
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    if (!from || !to) {
      return NextResponse.json(
        { success: false, error: "Не указаны даты" },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("bookings")
      .select("booking_date, start_time, end_time, gazebo_number")
      .eq("status", "active")
      .gte("booking_date", from)
      .lte("booking_date", to)
      .order("booking_date")
      .order("start_time");

    if (error) {
      console.error("Ошибка Supabase:", error);

      return NextResponse.json(
        { success: false, error: "Не удалось загрузить бронирования" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      bookings: data ?? [],
    });
  } catch (error) {
    console.error("Ошибка API:", error);

    return NextResponse.json(
      { success: false, error: "Внутренняя ошибка сервера" },
      { status: 500 }
    );
  }
}

// Создание бронирования
export async function POST(request: Request) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken) {
      return NextResponse.json(
        { success: false, error: "Токен бота не настроен" },
        { status: 500 }
      );
    }

    const body = await request.json();

    const {
      initData,
      bookingDate,
      startTime,
      durationHours,
    } = body;

    // Проверяем переданные данные
    if (
      typeof initData !== "string" ||
      !initData ||
      typeof bookingDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(bookingDate) ||
      typeof startTime !== "string" ||
      !/^\d{2}:\d{2}$/.test(startTime) ||
      !Number.isInteger(durationHours)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Проверьте переданные данные бронирования",
        },
        { status: 400 }
      );
    }

    // Проверяем подлинность данных Telegram
    validate(initData, botToken, { expiresIn: 3600 });

    const telegramData = parse(initData);
    const telegramUser = telegramData.user;

    if (!telegramUser?.id) {
      return NextResponse.json(
        {
          success: false,
          error: "Не удалось определить пользователя Telegram",
        },
        { status: 401 }
      );
    }

    // Находим пользователя в базе данных
    const { data: userRecord, error: userError } = await supabaseAdmin
      .from("telegram_users")
      .select("id")
      .eq("telegram_id", String(telegramUser.id))
      .maybeSingle();

    if (userError) {
      console.error("Ошибка поиска пользователя:", userError);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить пользователя",
        },
        { status: 500 }
      );
    }

    if (!userRecord) {
      return NextResponse.json(
        {
          success: false,
          error: "Пользователь не найден. Откройте приложение через Telegram.",
        },
        { status: 403 }
      );
    }

    // Проверяем наличие активной привязки помещения
    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("unit_members")
        .select("unit_id")
        .eq("telegram_user_id", userRecord.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      console.error("Ошибка проверки привязки:", membershipError);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить привязку помещения",
        },
        { status: 500 }
      );
    }

    if (!membership) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Чтобы бронировать беседку, сначала привяжитесь к квартире или апартаменту. Если вы уже отправили заявку, дождитесь её подтверждения.",
          code: "UNIT_NOT_LINKED",
        },
        { status: 403 }
      );
    }

    // Создаём бронь через защищённую функцию Supabase.
    // ID помещения берём только из проверенной привязки в базе.
    const { data, error } = await supabaseAdmin.rpc(
      "create_gazebo_booking",
      {
        p_telegram_user_id: String(telegramUser.id),
        p_unit_id: membership.unit_id,
        p_booking_date: bookingDate,
        p_start_time: startTime,
        p_duration_hours: durationHours,
      }
    );

    if (error) {
      console.error("Ошибка создания брони:", error);

      return NextResponse.json(
        {
          success: false,
          error:
            "Не удалось создать бронирование. Проверьте выбранное время и ограничения.",
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      booking: data,
    });
  } catch (error) {
    console.error("Ошибка создания бронирования:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить запрос или создать бронирование.",
      },
      { status: 401 }
    );
  }
}