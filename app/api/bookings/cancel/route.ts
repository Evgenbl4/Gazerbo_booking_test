import { NextRequest, NextResponse } from "next/server";
import { parse, validate } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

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

    // Отменяем бронирование через защищённую функцию Supabase.
    // Функция сама проверяет, что бронь принадлежит помещению пользователя.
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