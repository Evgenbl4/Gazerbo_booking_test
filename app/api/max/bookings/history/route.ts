import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

async function getMaxUser(initData: unknown) {
  if (typeof initData !== "string" || !initData) {
    return null;
  }

  const maxData = validateMaxInitData(initData);

  const { data: user, error } = await supabaseAdmin
    .from("max_users")
    .select("id, max_id, first_name, last_name")
    .eq("max_id", String(maxData.id))
    .maybeSingle();

  if (error) {
    console.error("MAX history user lookup error:", error);
    throw error;
  }

  return user;
}

export async function GET(request: NextRequest) {
  try {
    const initData = request.nextUrl.searchParams.get("initData");

    // Проверяем пользователя MAX
    const user = await getMaxUser(initData);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить пользователя MAX",
        },
        { status: 401 }
      );
    }

    // Получаем только подтверждённую привязку помещения
    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("max_unit_members")
        .select("unit_id")
        .eq("max_user_id", user.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      throw membershipError;
    }

    if (!membership) {
      return NextResponse.json({
        success: true,
        history: [],
      });
    }

    // Получаем завершённые и отменённые бронирования помещения
    const { data: bookings, error: bookingsError } =
      await supabaseAdmin
        .from("bookings")
        .select(
          "id, gazebo_number, booking_date, start_time, end_time, status, cancelled_at, cancelled_by_actor_type, cancelled_by_telegram_user_id, cancelled_by_max_user_id"
        )
        .eq("unit_id", membership.unit_id)
        .in("status", ["completed", "cancelled"])
        .order("booking_date", { ascending: false })
        .order("start_time", { ascending: false });

    if (bookingsError) {
      throw bookingsError;
    }

    if (!bookings || bookings.length === 0) {
      return NextResponse.json({
        success: true,
        history: [],
      });
    }

    // Собираем ID пользователей Telegram
    const telegramUserIds = Array.from(
      new Set(
        bookings
          .filter(
            (booking) =>
              booking.cancelled_by_telegram_user_id !== null
          )
          .map(
            (booking) => booking.cancelled_by_telegram_user_id!
          )
      )
    );

    // Собираем ID пользователей MAX
    const maxUserIds = Array.from(
      new Set(
        bookings
          .filter(
            (booking) => booking.cancelled_by_max_user_id !== null
          )
          .map((booking) => booking.cancelled_by_max_user_id!)
      )
    );

    // Загружаем имена пользователей Telegram
    const telegramNames = new Map<number, string>();

    if (telegramUserIds.length > 0) {
      const { data: telegramUsers, error: telegramError } =
        await supabaseAdmin
          .from("telegram_users")
          .select("id, first_name, last_name")
          .in("id", telegramUserIds);

      if (telegramError) {
        throw telegramError;
      }

      for (const telegramUser of telegramUsers ?? []) {
        const name = [
          telegramUser.first_name,
          telegramUser.last_name,
        ]
          .filter(Boolean)
          .join(" ");

        telegramNames.set(
          telegramUser.id,
          name || "Имя не указано"
        );
      }
    }

    // Загружаем имена пользователей MAX
    const maxNames = new Map<number, string>();

    if (maxUserIds.length > 0) {
      const { data: maxUsers, error: maxError } =
        await supabaseAdmin
          .from("max_users")
          .select("id, first_name, last_name")
          .in("id", maxUserIds);

      if (maxError) {
        throw maxError;
      }

      for (const maxUser of maxUsers ?? []) {
        const name = [
          maxUser.first_name,
          maxUser.last_name,
        ]
          .filter(Boolean)
          .join(" ");

        maxNames.set(
          maxUser.id,
          name || "Имя не указано"
        );
      }
    }

    // Проверяем, какие Telegram-пользователи являются администраторами
    const adminIds = new Set<number>();

    if (telegramUserIds.length > 0) {
      const { data: admins, error: adminsError } =
        await supabaseAdmin
          .from("admins")
          .select("telegram_user_id")
          .in("telegram_user_id", telegramUserIds);

      if (adminsError) {
        throw adminsError;
      }

      for (const admin of admins ?? []) {
        adminIds.add(admin.telegram_user_id);
      }
    }

    // Формируем историю
    const history = bookings.map((booking) => {
      let cancelledByName: string | null = null;
      let cancelledByRole: string | null = null;

      if (booking.status === "cancelled") {
        if (booking.cancelled_by_actor_type === "admin") {
          const adminId = booking.cancelled_by_telegram_user_id;

          cancelledByRole = "Администратор";

          cancelledByName =
            adminId !== null
              ? telegramNames.get(adminId) ?? "Имя не указано"
              : "Имя не указано";
        } else if (
          booking.cancelled_by_actor_type === "resident"
        ) {
          cancelledByRole = "Жилец";

          if (booking.cancelled_by_max_user_id !== null) {
            cancelledByName =
              maxNames.get(booking.cancelled_by_max_user_id) ??
              "Имя не указано";
          } else if (
            booking.cancelled_by_telegram_user_id !== null
          ) {
            cancelledByName =
              telegramNames.get(
                booking.cancelled_by_telegram_user_id
              ) ?? "Имя не указано";
          } else {
            cancelledByName = "Имя не указано";
          }
        } else {
          cancelledByRole = "Не указано";
          cancelledByName = "Не указано";
        }
      }

      return {
        id: booking.id,
        gazeboNumber: booking.gazebo_number,
        bookingDate: booking.booking_date,
        startTime: booking.start_time,
        endTime: booking.end_time,
        status: booking.status,
        cancelledAt: booking.cancelled_at,
        cancelledByName,
        cancelledByRole,
      };
    });

    return NextResponse.json({
      success: true,
      history,
    });
  } catch (error) {
    console.error("MAX booking history error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось загрузить историю бронирований",
      },
      { status: 500 }
    );
  }
}
