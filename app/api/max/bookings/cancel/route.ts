import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const { initData, bookingId } = body ?? {};

    if (!initData || typeof initData !== "string" || !bookingId) {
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

    // Проверяем подлинность данных MAX
    const maxUser = validateMaxInitData(initData);

    // Находим пользователя MAX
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
          error: "Пользователь MAX не найден.",
        },
        { status: 404 }
      );
    }

    // Получаем информацию о бронировании до отмены
    const { data: booking, error: bookingLookupError } =
      await supabaseAdmin
        .from("bookings")
        .select(
          "id, unit_id, gazebo_number, booking_date, start_time, end_time"
        )
        .eq("id", parsedBookingId)
        .eq("status", "active")
        .maybeSingle();

    if (bookingLookupError) {
      console.error(
        "Ошибка поиска бронирования MAX:",
        bookingLookupError
      );

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось получить информацию о бронировании.",
        },
        { status: 500 }
      );
    }

    if (!booking) {
      return NextResponse.json(
        {
          success: false,
          error: "Активное бронирование не найдено.",
        },
        { status: 404 }
      );
    }

    // SQL-функция проверяет право MAX-пользователя на отмену
    const { data, error: cancelError } = await supabaseAdmin.rpc(
      "cancel_gazebo_booking_max",
      {
        p_max_user_id: user.id,
        p_booking_id: parsedBookingId,
      }
    );

    if (cancelError) {
      console.error(
        "Ошибка отмены MAX-бронирования:",
        cancelError
      );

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

    // Записываем отмену в общий журнал
    const { error: logError } = await supabaseAdmin
      .from("logs")
      .insert({
        actor_type: "resident",
        max_user_id: user.id,
        unit_id: booking.unit_id,
        action: "booking_cancelled",
        booking_id: booking.id,
        gazebo_number: booking.gazebo_number,
        booking_date: booking.booking_date,
        start_time: booking.start_time,
        end_time: booking.end_time,
        details: {
          source: "resident",
          platform: "max",
        },
      });

    if (logError) {
      console.error(
        "Ошибка записи отмены MAX-бронирования в журнал:",
        logError
      );
    }

    return NextResponse.json({
      success: true,
      result: data,
    });
  } catch (error) {
    console.error(
      "Ошибка POST /api/max/bookings/cancel:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить запрос на отмену бронирования MAX.",
      },
      { status: 401 }
    );
  }
}
