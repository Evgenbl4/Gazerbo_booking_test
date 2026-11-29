import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

export const runtime = "nodejs";

type TelegramUser = {
  id: number;
  first_name?: string;
};

async function getTelegramUser(initData: string): Promise<TelegramUser | null> {
  try {
    validate(initData, process.env.TELEGRAM_BOT_TOKEN!);

    const parsed = parse(initData);
    const user = parsed.user as TelegramUser | undefined;

    return user ?? null;
  } catch {
    return null;
  }
}

// Получить ожидающие подтверждения заявки для помещений текущего пользователя
export async function GET(request: NextRequest) {
  try {
    const initData = request.nextUrl.searchParams.get("initData");

    if (!initData) {
      return NextResponse.json(
        { error: "Не переданы данные Telegram" },
        { status: 400 }
      );
    }

    const telegramUser = await getTelegramUser(initData);

    if (!telegramUser) {
      return NextResponse.json(
        { error: "Не удалось проверить пользователя Telegram" },
        { status: 401 }
      );
    }

    const { data: currentUser, error: currentUserError } =
      await supabaseAdmin
        .from("telegram_users")
        .select("id")
        .eq("telegram_id", String(telegramUser.id))
        .maybeSingle();

    if (currentUserError) {
      throw currentUserError;
    }

    if (!currentUser) {
      return NextResponse.json({ requests: [] });
    }

    const { data: memberships, error: membershipsError } =
      await supabaseAdmin
        .from("unit_members")
        .select("unit_id")
        .eq("telegram_user_id", currentUser.id)
        .eq("status", "active");

    if (membershipsError) {
      throw membershipsError;
    }

    const unitIds = (memberships ?? []).map((item) => item.unit_id);

    if (unitIds.length === 0) {
      return NextResponse.json({ requests: [] });
    }

    const { data: pendingRequests, error: pendingError } =
      await supabaseAdmin
        .from("unit_members")
        .select("id, unit_id, telegram_user_id, created_at")
        .in("unit_id", unitIds)
        .eq("status", "pending");

    if (pendingError) {
      throw pendingError;
    }

    const requests = await Promise.all(
      (pendingRequests ?? []).map(async (item) => {
        const [unitResult, senderResult] = await Promise.all([
          supabaseAdmin
            .from("units")
            .select("unit_type, unit_number")
            .eq("id", item.unit_id)
            .maybeSingle(),

          supabaseAdmin
            .from("telegram_users")
            .select("first_name")
            .eq("id", item.telegram_user_id)
            .maybeSingle(),
        ]);

        if (unitResult.error) {
          throw unitResult.error;
        }

        if (senderResult.error) {
          throw senderResult.error;
        }

        return {
          id: item.id,
          unitId: item.unit_id,
          unitType: unitResult.data?.unit_type ?? null,
          unitNumber: unitResult.data?.unit_number ?? null,
          firstName: senderResult.data?.first_name ?? "Жилец",
          createdAt: item.created_at,
        };
      })
    );

    return NextResponse.json({ requests });
  } catch (error) {
    console.error("GET /api/unit-requests error:", error);

    return NextResponse.json(
      { error: "Не удалось загрузить заявки" },
      { status: 500 }
    );
  }
}

// Подтвердить или отклонить заявку
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const initData = body.initData;
    const requestId = Number(body.requestId);
    const action = body.action;

    if (!initData || !Number.isInteger(requestId) || requestId <= 0) {
      return NextResponse.json(
        { error: "Некорректные данные запроса" },
        { status: 400 }
      );
    }

    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        { error: "Неизвестное действие" },
        { status: 400 }
      );
    }

    const telegramUser = await getTelegramUser(initData);

    if (!telegramUser) {
      return NextResponse.json(
        { error: "Не удалось проверить пользователя Telegram" },
        { status: 401 }
      );
    }

    const { data: currentUser, error: currentUserError } =
      await supabaseAdmin
        .from("telegram_users")
        .select("id")
        .eq("telegram_id", String(telegramUser.id))
        .maybeSingle();

    if (currentUserError) {
      throw currentUserError;
    }

    if (!currentUser) {
      return NextResponse.json(
        { error: "Пользователь не найден" },
        { status: 404 }
      );
    }

    // Получаем заявку
    const { data: pendingRequest, error: pendingError } =
      await supabaseAdmin
        .from("unit_members")
        .select("id, unit_id, telegram_user_id, status")
        .eq("id", requestId)
        .eq("status", "pending")
        .maybeSingle();

    if (pendingError) {
      throw pendingError;
    }

    if (!pendingRequest) {
      return NextResponse.json(
        { error: "Заявка не найдена или уже обработана" },
        { status: 404 }
      );
    }

    // Проверяем, что текущий пользователь является жильцом помещения
    const { data: activeMembership, error: membershipError } =
      await supabaseAdmin
        .from("unit_members")
        .select("id")
        .eq("unit_id", pendingRequest.unit_id)
        .eq("telegram_user_id", currentUser.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      throw membershipError;
    }

    if (!activeMembership) {
      return NextResponse.json(
        { error: "У вас нет прав для обработки этой заявки" },
        { status: 403 }
      );
    }

    // Получаем сведения о помещении
    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("unit_type, unit_number")
      .eq("id", pendingRequest.unit_id)
      .maybeSingle();

    if (unitError) {
      throw unitError;
    }

    if (!unit) {
      return NextResponse.json(
        { error: "Помещение не найдено" },
        { status: 404 }
      );
    }

    if (action === "approve") {
      const { error: updateError } = await supabaseAdmin
        .from("unit_members")
        .update({ status: "active" })
        .eq("id", requestId)
        .eq("status", "pending");

      if (updateError) {
        throw updateError;
      }

      // Записываем подтверждение в журнал
      const { error: logError } = await supabaseAdmin
        .from("logs")
        .insert({
          actor_type: "resident",
          telegram_user_id: currentUser.id,
          unit_id: pendingRequest.unit_id,
          action: "unit_member_approved",
          details: {
            approvedTelegramUserId: pendingRequest.telegram_user_id,
            membershipId: pendingRequest.id,
            unitType: unit.unit_type,
            unitNumber: unit.unit_number,
          },
        });

      if (logError) {
        console.error("Ошибка записи подтверждения в журнал:", logError);
      }

      return NextResponse.json({
        success: true,
        message: "Заявка подтверждена",
      });
    }

    // Отклоняем заявку
    const { error: deleteError } = await supabaseAdmin
      .from("unit_members")
      .delete()
      .eq("id", requestId)
      .eq("status", "pending");

    if (deleteError) {
      throw deleteError;
    }

    // Записываем отклонение в журнал
    const { error: logError } = await supabaseAdmin
      .from("logs")
      .insert({
        actor_type: "resident",
        telegram_user_id: currentUser.id,
        unit_id: pendingRequest.unit_id,
        action: "unit_member_request_rejected",
        details: {
          rejectedTelegramUserId: pendingRequest.telegram_user_id,
          membershipId: pendingRequest.id,
          unitType: unit.unit_type,
          unitNumber: unit.unit_number,
        },
      });

    if (logError) {
      console.error("Ошибка записи отклонения в журнал:", logError);
    }

    return NextResponse.json({
      success: true,
      message: "Заявка отклонена",
    });
  } catch (error) {
    console.error("POST /api/unit-requests error:", error);

    return NextResponse.json(
      { error: "Не удалось обработать заявку" },
      { status: 500 }
    );
  }
}