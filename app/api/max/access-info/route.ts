import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const initData = request.nextUrl.searchParams.get("initData");

    if (!initData) {
      return NextResponse.json(
        { success: false, error: "Не удалось проверить MAX" },
        {
          status: 401,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    // Проверяем подлинность данных запуска MAX.
    const maxUser = validateMaxInitData(initData);
    const maxUserId = maxUser.id;

    // Находим пользователя в базе.
    const { data: user, error: userError } = await supabaseAdmin
      .from("max_users")
      .select("id")
      .eq("max_id", String(maxUserId))
      .maybeSingle();

    if (userError) {
      throw userError;
    }

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Пользователь не найден" },
        {
          status: 401,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    // Получаем только подтверждённую привязку к помещению.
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
      return NextResponse.json(
        {
          success: true,
          available: false,
          accessCode: null,
          instruction: "",
          bookings: [],
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    // Определяем сегодняшнюю дату по московскому времени.
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Moscow",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    // Получаем все действующие бронирования помещения.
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
      return NextResponse.json(
        {
          success: true,
          available: false,
          accessCode: null,
          instruction: "",
          bookings: [],
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    // Загружаем общий код и инструкцию из настроек.
    const { data: settings, error: settingsError } = await supabaseAdmin
      .from("gazebo_access_settings")
      .select("access_code, instruction")
      .eq("id", 1)
      .single();

    if (settingsError) {
      throw settingsError;
    }

    return NextResponse.json(
      {
        success: true,
        available: Boolean(settings?.access_code),
        accessCode: settings?.access_code ?? null,
        instruction: settings?.instruction ?? "",
        bookings,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Ошибка получения информации о доступе MAX:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось получить информацию о доступе",
      },
      {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }
}
