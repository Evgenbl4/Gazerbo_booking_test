import { NextRequest, NextResponse } from "next/server";
import { parse, validate } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";
import { checkTelegramGroupMembership } from "@/app/lib/telegram-group";

// Получение бронирований и закрытий для календаря
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const from = searchParams.get("from");
    const to = searchParams.get("to");

    if (!from || !to) {
      return NextResponse.json(
        {
          success: false,
          error: "Не указан период календаря.",
        },
        { status: 400 }
      );
    }

    // Загружаем активные бронирования
    const { data: bookings, error: bookingsError } =
      await supabaseAdmin
        .from("bookings")
        .select(
          "id, booking_date, start_time, end_time, gazebo_number, unit_id"
        )
        .eq("status", "active")
        .gte("booking_date", from)
        .lte("booking_date", to)
        .order("booking_date", { ascending: true })
        .order("start_time", { ascending: true });

    if (bookingsError) {
      console.error("Ошибка загрузки бронирований:", bookingsError);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось загрузить бронирования.",
        },
        { status: 500 }
      );
    }

    // Загружаем закрытия беседок
    const { data: blocks, error: blocksError } =
      await supabaseAdmin
        .from("gazebo_blocks")
        .select(
          "id, gazebo_number, booking_date, start_time, end_time, reason"
        )
        .gte("booking_date", from)
        .lte("booking_date", to)
        .order("booking_date", { ascending: true })
        .order("start_time", { ascending: true });

    if (blocksError) {
      console.error("Ошибка загрузки закрытий:", blocksError);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось загрузить информацию о закрытиях беседок.",
        },
        { status: 500 }
      );
    }

    // Получаем номера помещений
    const unitIds = [
      ...new Set((bookings ?? []).map((booking) => booking.unit_id)),
    ];

    let units: {
      id: number;
      unit_type: "flat" | "apartment";
      unit_number: number;
    }[] = [];

    if (unitIds.length > 0) {
      const { data: unitsData, error: unitsError } =
        await supabaseAdmin
          .from("units")
          .select("id, unit_type, unit_number")
          .in("id", unitIds);

      if (unitsError) {
        console.error("Ошибка загрузки помещений:", unitsError);

        return NextResponse.json(
          {
            success: false,
            error: "Не удалось загрузить информацию о помещениях.",
          },
          { status: 500 }
        );
      }

      units = unitsData ?? [];
    }

    // Формируем список бронирований
    const result = (bookings ?? []).map((booking) => {
      const unit = units.find(
        (item) => item.id === booking.unit_id
      );

      return {
        id: booking.id,
        booking_date: booking.booking_date,
        start_time: booking.start_time,
        end_time: booking.end_time,
        gazebo_number: booking.gazebo_number,
        unit_type: unit?.unit_type ?? null,
        unit_number: unit?.unit_number ?? null,
      };
    });

    // Возвращаем бронирования и закрытия
    return NextResponse.json({
      success: true,
      bookings: result,
      blocks: blocks ?? [],
    });
  } catch (error) {
    console.error("Ошибка GET /api/bookings:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось загрузить данные календаря.",
      },
      { status: 500 }
    );
  }
}

// Создание бронирования
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const {
      initData,
      bookingDate,
      startTime,
      durationHours,
      gazeboNumber,
    } = body;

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

    if (
      !initData ||
      !bookingDate ||
      !startTime ||
      durationHours === undefined ||
      gazeboNumber === undefined
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Не заполнены обязательные данные.",
        },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) {
      return NextResponse.json(
        {
          success: false,
          error: "Некорректная дата.",
        },
        { status: 400 }
      );
    }

    if (!/^\d{2}:\d{2}$/.test(startTime)) {
      return NextResponse.json(
        {
          success: false,
          error: "Некорректное время.",
        },
        { status: 400 }
      );
    }

    if (
      !Number.isInteger(durationHours) ||
      durationHours < 1 ||
      durationHours > 6
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Длительность должна быть от 1 до 6 часов.",
        },
        { status: 400 }
      );
    }

    if (
      !Number.isInteger(gazeboNumber) ||
      ![1, 2].includes(gazeboNumber)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Выберите беседку №1 или №2.",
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

    // Проверяем членство в общей группе жильцов
    let isGroupMember: boolean;

    try {
      isGroupMember = await checkTelegramGroupMembership(
        telegramData.user.id
      );
    } catch (error) {
      console.error("Ошибка проверки членства в группе:", error);

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить участие в группе. Попробуйте позже.",
        },
        { status: 503 }
      );
    }

    if (!isGroupMember) {
      return NextResponse.json(
        {
          success: false,
          error: "Доступ к бронированию есть только у участников группы жильцов.",
          code: "GROUP_MEMBERSHIP_REQUIRED",
        },
        { status: 403 }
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
          error: "Пользователь не найден. Откройте приложение заново.",
        },
        { status: 404 }
      );
    }

    // Проверяем активную привязку помещения
    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("unit_members")
        .select("unit_id")
        .eq("telegram_user_id", telegramUser.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError || !membership) {
      return NextResponse.json(
        {
          success: false,
          error: "Сначала привяжите помещение в своём профиле.",
        },
        { status: 403 }
      );
    }

    // Создаём бронирование через Supabase RPC
    const { data, error: bookingError } =
      await supabaseAdmin.rpc("create_gazebo_booking", {
        p_telegram_user_id: telegramId,
        p_unit_id: membership.unit_id,
        p_booking_date: bookingDate,
        p_start_time: startTime,
        p_duration_hours: durationHours,
        p_gazebo_number: gazeboNumber,
      });

    if (bookingError) {
      console.error("Ошибка создания бронирования:", bookingError);

      return NextResponse.json(
        {
          success: false,
          error:
            bookingError.message ||
            "Не удалось создать бронирование. Проверьте выбранное время и ограничения.",
        },
        { status: 400 }
      );
    }

    // Запись в logs выполняется автоматически триггером Supabase
    return NextResponse.json({
      success: true,
      booking: data,
    });
  } catch (error) {
    console.error("Ошибка POST /api/bookings:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить запрос или создать бронирование.",
      },
      { status: 401 }
    );
  }
}