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

  if (!telegramId) return null;

  const { data: telegramUser } = await supabaseAdmin
    .from("telegram_users")
    .select("id")
    .eq("telegram_id", telegramId)
    .maybeSingle();

  if (!telegramUser) return null;

  const { data: admin } = await supabaseAdmin
    .from("admins")
    .select("id")
    .eq("telegram_user_id", telegramUser.id)
    .maybeSingle();

  return admin;
}

export async function POST(request: NextRequest) {
  try {
    const { initData } = await request.json();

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

    const { data: logs, error } = await supabaseAdmin
      .from("logs")
      .select(`
        id,
        actor_type,
        telegram_user_id,
        unit_id,
        action,
        booking_id,
        block_id,
        gazebo_number,
        booking_date,
        start_time,
        end_time,
        reason,
        details,
        created_at
      `)
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) {
      console.error("Ошибка загрузки журнала:", error);
      throw error;
    }

    const unitIds = [
      ...new Set((logs ?? [])
        .map((log) => log.unit_id)
        .filter((id): id is number => id !== null)),
    ];

    let units: {
      id: number;
      unit_type: string;
      unit_number: number;
    }[] = [];

    if (unitIds.length > 0) {
      const { data: unitsData, error: unitsError } =
        await supabaseAdmin
          .from("units")
          .select("id, unit_type, unit_number")
          .in("id", unitIds);

      if (unitsError) throw unitsError;

      units = unitsData ?? [];
    }

    const result = (logs ?? []).map((log) => {
      const unit = units.find((item) => item.id === log.unit_id);

      return {
        ...log,
        unit_type: unit?.unit_type ?? null,
        unit_number: unit?.unit_number ?? null,
      };
    });

    return NextResponse.json({
      success: true,
      logs: result,
    });
  } catch (error) {
    console.error("Ошибка POST /api/admin/logs:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось загрузить журнал действий",
      },
      { status: 500 }
    );
  }
}