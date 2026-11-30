import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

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
      .select("id")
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

    // Записываем создание бронирования в общий журнал
    const bookingResult =
      typeof data === "string" ? JSON.parse(data) : data;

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
