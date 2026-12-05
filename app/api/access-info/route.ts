import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";
import { checkTelegramGroupMembership } from "@/app/lib/telegram-group";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const initData = request.nextUrl.searchParams.get("initData");
    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken || !initData) {
      return NextResponse.json(
        { success: false, error: "Не удалось проверить Telegram" },
        { status: 401 }
      );
    }

    // Проверяем подлинность данных запуска Telegram.
    validate(initData, botToken, { expiresIn: 3600 });

    const telegramData = parse(initData);
    const telegramId = telegramData.user?.id;

    if (!telegramId) {
      return NextResponse.json(
        { success: false, error: "Пользователь Telegram не найден" },
        { status: 401 }
      );
    }

    // Проверяем участие в группе жильцов.
    const isGroupMember = await checkTelegramGroupMembership(telegramId);

    if (!isGroupMember) {
      return NextResponse.json(
        { success: false, error: "Доступ разрешён только участникам группы жильцов" },
        { status: 403 }
      );
    }

    // Находим пользователя в базе.
    const { data: user, error: userError } = await supabaseAdmin
      .from("telegram_users")
      .select("id")
      .eq("telegram_id", String(telegramId))
      .maybeSingle();

    if (userError) {
      throw userError;
    }

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Пользователь не найден" },
        { status: 401 }
      );
    }

    // Получаем только подтверждённую привязку.
    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("unit_members")
        .select("unit_id")
        .eq("telegram_user_id", user.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      throw membershipError;
    }

    if (!membership) {
      return NextResponse.json({
        success: true,
        available: false,
        accessCode: null,
        instruction: "",
        bookings: [],
      });
    }

    // Определяем сегодняшнюю дату по московскому времени.
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Moscow",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    // Проверяем активные бронирования этого помещения.
    const { data: bookings, error: bookingsError } = await supabaseAdmin
      .from("bookings")
      .select("id, booking_date, start_time, end_time, gazebo_number")
      .eq("unit_id", membership.unit_id)
      .eq("status", "active")
      .gte("booking_date", today)
      .order("booking_date", { ascending: true })
      .order("start_time", { ascending: true });

    if (bookingsError) {
      throw bookingsError;
    }

    if (!bookings || bookings.length === 0) {
      return NextResponse.json({
        success: true,
        available: false,
        accessCode: null,
        instruction: "",
        bookings: [],
      });
    }

    // Загружаем общий код и инструкцию.
    const { data: settings, error: settingsError } = await supabaseAdmin
      .from("gazebo_access_settings")
      .select("access_code, instruction")
      .eq("id", 1)
      .single();

    if (settingsError) {
      throw settingsError;
    }

    return NextResponse.json({
      success: true,
      available: Boolean(settings?.access_code),
      accessCode: settings?.access_code ?? null,
      instruction: settings?.instruction ?? "",
      bookings,
    });
  } catch (error) {
    console.error("Ошибка получения информации о доступе Telegram:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось получить информацию о доступе",
      },
      { status: 500 }
    );
  }
}
