import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

export async function POST(request: NextRequest) {
  try {
    const { initData, bookingId } = await request.json();

    if (!initData || !bookingId) {
      return NextResponse.json(
        { success: false, error: "Не хватает данных для отмены брони" },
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

    const { data: admin, error: adminError } = await supabaseAdmin
      .from("admins")
      .select("id, telegram_user_id")
      .eq("telegram_user_id", telegramUser.id)
      .maybeSingle();

    if (adminError || !admin) {
      return NextResponse.json(
        { success: false, error: "Нет прав администратора" },
        { status: 403 }
      );
    }

    const { data: booking, error: bookingError } = await supabaseAdmin
      .from("bookings")
      .select("id, status")
      .eq("id", bookingId)
      .maybeSingle();

    if (bookingError || !booking) {
      return NextResponse.json(
        { success: false, error: "Бронирование не найдено" },
        { status: 404 }
      );
    }

    if (booking.status !== "active") {
      return NextResponse.json(
        { success: false, error: "Это бронирование уже отменено" },
        { status: 400 }
      );
    }

    const { data: updatedBooking, error: updateError } = await supabaseAdmin
      .from("bookings")
      .update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        cancelled_by_actor_type: "admin",
        cancelled_by_telegram_user_id: admin.telegram_user_id,
        cancelled_by_max_user_id: null,
      })
      .eq("id", bookingId)
      .eq("status", "active")
      .select("id")
      .maybeSingle();

    if (updateError) {
      throw updateError;
    }

    if (!updatedBooking) {
      return NextResponse.json(
        { success: false, error: "Бронирование уже отменено" },
        { status: 409 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Ошибка отмены бронирования администратором:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось отменить бронирование",
      },
      { status: 500 }
    );
  }
}
