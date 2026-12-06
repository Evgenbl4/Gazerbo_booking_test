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

  if (!admin) return null;

  return {
    id: admin.id,
    telegramUserId: telegramUser.id,
  };
}

function getDisplayName(
  user: {
    first_name?: string | null;
    last_name?: string | null;
    username?: string | null;
    telegram_id?: string | number | null;
    max_id?: string | number | null;
  } | null
) {
  if (!user) return "Имя не указано";

  const fullName = [user.first_name, user.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  if (fullName) return fullName;
  if (user.username) return `@${user.username}`;

  return "Имя не указано";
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
        max_user_id,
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

    if (error) throw error;

    const currentLogs = logs ?? [];

    const cancelledBookingIds = [
      ...new Set(
        currentLogs
          .filter(
            (log) =>
              log.action === "booking_cancelled" &&
              log.booking_id !== null
          )
          .map((log) => log.booking_id as number)
      ),
    ];

    let creationLogs: typeof currentLogs = [];

    if (cancelledBookingIds.length > 0) {
      const { data: created, error: createdError } =
        await supabaseAdmin
          .from("logs")
          .select(`
            id,
            actor_type,
            telegram_user_id,
            max_user_id,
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
          .eq("action", "booking_created")
          .in("booking_id", cancelledBookingIds);

      if (createdError) throw createdError;

      creationLogs = created ?? [];
    }

    const allLogs = [...currentLogs];

    for (const creationLog of creationLogs) {
      if (!allLogs.some((item) => item.id === creationLog.id)) {
        allLogs.push(creationLog);
      }
    }

    const telegramUserIds = [
      ...new Set(
        allLogs
          .map((log) => log.telegram_user_id)
          .filter((id): id is number => id !== null)
      ),
    ];

    const maxUserIds = [
      ...new Set(
        allLogs
          .map((log) => log.max_user_id)
          .filter((id): id is number => id !== null)
      ),
    ];

    const unitIds = [
      ...new Set(
        allLogs
          .map((log) => log.unit_id)
          .filter((id): id is number => id !== null)
      ),
    ];

    const [
      telegramResult,
      maxResult,
      unitsResult,
      maintenanceResult,
    ] = await Promise.all([
      telegramUserIds.length > 0
        ? supabaseAdmin
            .from("telegram_users")
            .select("id, telegram_id, username, first_name, last_name")
            .in("id", telegramUserIds)
        : Promise.resolve({ data: [], error: null }),

      maxUserIds.length > 0
        ? supabaseAdmin
            .from("max_users")
            .select("id, max_id, username, first_name, last_name")
            .in("id", maxUserIds)
        : Promise.resolve({ data: [], error: null }),

      unitIds.length > 0
        ? supabaseAdmin
            .from("units")
            .select("id, unit_type, unit_number, unit_letter")
            .in("id", unitIds)
        : Promise.resolve({ data: [], error: null }),

      supabaseAdmin
        .from("maintenance_status")
        .select(`
          last_started_at,
          last_finished_at,
          success,
          deleted_logs,
          deleted_completed_bookings,
          deleted_cancelled_bookings,
          deleted_blocks,
          last_error
        `)
        .eq("id", 1)
        .maybeSingle(),
    ]);

    if (telegramResult.error) throw telegramResult.error;
    if (maxResult.error) throw maxResult.error;
    if (unitsResult.error) throw unitsResult.error;
    if (maintenanceResult.error) throw maintenanceResult.error;

    const telegramUsers = telegramResult.data ?? [];
    const maxUsers = maxResult.data ?? [];
    const units = unitsResult.data ?? [];

    const getLogActorName = (log: (typeof allLogs)[number]) => {
      if (log.max_user_id !== null) {
        const user =
          maxUsers.find((item) => item.id === log.max_user_id) ?? null;

        return getDisplayName(user);
      }

      if (log.telegram_user_id !== null) {
        const user =
          telegramUsers.find(
            (item) => item.id === log.telegram_user_id
          ) ?? null;

        return getDisplayName(user);
      }

      return log.actor_type === "admin"
        ? "Администратор"
        : "Система";
    };

    const createdByBookingId = new Map<number, string>();

    for (const log of allLogs) {
      if (
        log.action === "booking_created" &&
        log.booking_id !== null
      ) {
        createdByBookingId.set(
          log.booking_id,
          getLogActorName(log)
        );
      }
    }

    const result = currentLogs.map((log) => {
      const unit = units.find((item) => item.id === log.unit_id);
      const actorName = getLogActorName(log);

      const bookedByName =
        log.booking_id !== null
          ? createdByBookingId.get(log.booking_id) ?? null
          : null;

      return {
        ...log,
        unit_type: unit?.unit_type ?? null,
        unit_number: unit?.unit_number ?? null,
        unit_letter: unit?.unit_letter ?? "",
        actor_name: actorName,
        booked_by_name:
          log.action === "booking_created"
            ? actorName
            : bookedByName,
        cancelled_by_name:
          log.action === "booking_cancelled"
            ? actorName
            : null,
      };
    });

    return NextResponse.json({
      success: true,
      logs: result,
      maintenance: maintenanceResult.data ?? null,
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
