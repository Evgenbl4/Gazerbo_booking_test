import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

export async function POST(request: NextRequest) {
  try {
    const { initData } = await request.json();

    if (!initData) {
      return NextResponse.json(
        { success: false, error: "Нет данных Telegram" },
        { status: 400 }
      );
    }

    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken) {
      throw new Error("Не настроен токен Telegram");
    }

    // Проверяем подлинность данных Telegram
    validate(initData, botToken, { expiresIn: 3600 });

    const telegramData = parse(initData);
    const telegramId = telegramData.user?.id;

    if (!telegramId) {
      return NextResponse.json(
        { success: false, error: "Не удалось определить пользователя" },
        { status: 401 }
      );
    }

    // Находим пользователя Telegram
    const { data: telegramUser, error: userError } = await supabaseAdmin
      .from("telegram_users")
      .select("id")
      .eq("telegram_id", telegramId)
      .single();

    if (userError || !telegramUser) {
      console.error("Ошибка поиска пользователя:", userError);

      return NextResponse.json(
        { success: false, error: "Пользователь не найден" },
        { status: 403 }
      );
    }

    // Проверяем права администратора
    const { data: admin, error: adminError } = await supabaseAdmin
      .from("admins")
      .select("id")
      .eq("telegram_user_id", telegramUser.id)
      .maybeSingle();

    if (adminError || !admin) {
      console.error("Ошибка проверки администратора:", adminError);

      return NextResponse.json(
        { success: false, error: "Нет прав администратора" },
        { status: 403 }
      );
    }

    // Получаем бронирования вместе с данными помещений
    const { data: bookings, error: bookingsError } = await supabaseAdmin
      .from("bookings")
      .select(`
        id,
        gazebo_number,
        booking_date,
        start_time,
        end_time,
        status,
        created_at,
        cancelled_at,
        units!bookings_unit_id_fkey (
          unit_type,
          unit_number,
          unit_letter
        )
      `)
      .order("booking_date", { ascending: false })
      .order("start_time", { ascending: false });

    if (bookingsError) {
      console.error(
        "Ошибка получения бронирований из Supabase:",
        bookingsError
      );

      throw bookingsError;
    }

    return NextResponse.json({
      success: true,
      bookings: bookings ?? [],
    });
  } catch (error) {
    console.error(
      "Ошибка загрузки бронирований администратора:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Не удалось загрузить бронирования",
      },
      { status: 500 }
    );
  }
}
