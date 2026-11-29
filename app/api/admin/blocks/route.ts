import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

async function checkAdmin(initData: string) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    throw new Error("Не настроен токен Telegram");
  }

  validate(initData, botToken, { expiresIn: 3600 });

  const telegramData = parse(initData);
  const telegramId = telegramData.user?.id;

  if (!telegramId) {
    return null;
  }

  const { data: telegramUser, error: userError } = await supabaseAdmin
    .from("telegram_users")
    .select("id")
    .eq("telegram_id", telegramId)
    .single();

  if (userError || !telegramUser) {
    return null;
  }

  const { data: admin, error: adminError } = await supabaseAdmin
    .from("admins")
    .select("id")
    .eq("telegram_user_id", telegramUser.id)
    .maybeSingle();

  if (adminError || !admin) {
    return null;
  }

  return admin;
}

// Получение списка закрытий
export async function GET(request: NextRequest) {
  try {
    const initData = request.headers.get("x-telegram-init-data");

    if (!initData) {
      return NextResponse.json(
        { success: false, error: "Не переданы данные Telegram" },
        { status: 401 }
      );
    }

    const admin = await checkAdmin(initData);

    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Нет прав администратора" },
        { status: 403 }
      );
    }

    const { data: blocks, error: blocksError } = await supabaseAdmin
      .from("gazebo_blocks")
      .select(
        "id, gazebo_number, booking_date, start_time, end_time, reason"
      )
      .order("booking_date", { ascending: true })
      .order("start_time", { ascending: true });

    if (blocksError) {
      throw blocksError;
    }

    return NextResponse.json({
      success: true,
      blocks: blocks || [],
    });
  } catch (error) {
    console.error("Ошибка загрузки закрытий:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось загрузить список закрытий",
      },
      { status: 500 }
    );
  }
}

// Создание закрытия беседки
export async function POST(request: NextRequest) {
  try {
    const {
      initData,
      gazeboNumber,
      bookingDate,
      startTime,
      endTime,
      reason,
    } = await request.json();

    if (
      !initData ||
      ![1, 2].includes(Number(gazeboNumber)) ||
      !bookingDate ||
      !startTime ||
      !endTime
    ) {
      return NextResponse.json(
        { success: false, error: "Заполните все обязательные поля" },
        { status: 400 }
      );
    }

    if (startTime >= endTime) {
      return NextResponse.json(
        {
          success: false,
          error: "Время окончания должно быть позже времени начала",
        },
        { status: 400 }
      );
    }

    const admin = await checkAdmin(initData);

    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Нет прав администратора" },
        { status: 403 }
      );
    }

    const { data: bookings, error: bookingsError } = await supabaseAdmin
      .from("bookings")
      .select("id, start_time, end_time")
      .eq("gazebo_number", Number(gazeboNumber))
      .eq("booking_date", bookingDate)
      .eq("status", "active")
      .lt("start_time", endTime)
      .gt("end_time", startTime);

    if (bookingsError) {
      throw bookingsError;
    }

    if (bookings && bookings.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            "На это время уже существует активное бронирование. Сначала отмените его.",
        },
        { status: 409 }
      );
    }

    const { data: existingBlocks, error: blocksError } = await supabaseAdmin
      .from("gazebo_blocks")
      .select("id")
      .eq("gazebo_number", Number(gazeboNumber))
      .eq("booking_date", bookingDate)
      .lt("start_time", endTime)
      .gt("end_time", startTime);

    if (blocksError) {
      throw blocksError;
    }

    if (existingBlocks && existingBlocks.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: "На это время беседка уже закрыта.",
        },
        { status: 409 }
      );
    }

    const { data: block, error: insertError } = await supabaseAdmin
      .from("gazebo_blocks")
      .insert({
        gazebo_number: Number(gazeboNumber),
        booking_date: bookingDate,
        start_time: startTime,
        end_time: endTime,
        reason: reason?.trim() || "Временно закрыта администрацией",
      })
      .select()
      .single();

    if (insertError) {
      throw insertError;
    }

    return NextResponse.json({
      success: true,
      block,
    });
  } catch (error) {
    console.error("Ошибка закрытия беседки:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось закрыть беседку",
      },
      { status: 500 }
    );
  }
}

// Снятие закрытия беседки
export async function DELETE(request: NextRequest) {
  try {
    const { initData, blockId } = await request.json();

    if (!initData || !blockId || !Number.isInteger(Number(blockId))) {
      return NextResponse.json(
        {
          success: false,
          error: "Не указано закрытие, которое нужно снять",
        },
        { status: 400 }
      );
    }

    const admin = await checkAdmin(initData);

    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Нет прав администратора" },
        { status: 403 }
      );
    }

    const { data: deletedBlocks, error: deleteError } = await supabaseAdmin
      .from("gazebo_blocks")
      .delete()
      .eq("id", Number(blockId))
      .select("id");

    if (deleteError) {
      throw deleteError;
    }

    if (!deletedBlocks || deletedBlocks.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Закрытие не найдено или уже снято",
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Закрытие беседки снято",
    });
  } catch (error) {
    console.error("Ошибка снятия закрытия беседки:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось снять закрытие беседки",
      },
      { status: 500 }
    );
  }
}