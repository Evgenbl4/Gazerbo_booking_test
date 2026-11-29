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
      return NextResponse.json(
        { success: false, error: "Нет прав администратора" },
        { status: 403 }
      );
    }

    // Получаем все бронирования вместе с помещениями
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
        units (
          unit_type,
          unit_number
        )
      `)
      .order("booking_date", { ascending: false })
      .order("start_time", { ascending: false });

    if (bookingsError) {
      throw bookingsError;
    }

    return NextResponse.json({
      success: true,
      bookings: bookings ?? [],
    });
  } catch (error) {
    console.error("Ошибка загрузки бронирований администратора:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось загрузить бронирования",
      },
      { status: 500 }
    );
  }
}