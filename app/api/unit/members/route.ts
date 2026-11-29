import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

export const runtime = "nodejs";

type TelegramUser = {
  id: number;
};

async function getCurrentUser(initData: unknown) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken || typeof initData !== "string" || !initData) {
      return null;
    }

    validate(initData, botToken, { expiresIn: 3600 });

    const parsed = parse(initData);
    const telegramUser = parsed.user as TelegramUser | undefined;

    if (!telegramUser?.id) {
      return null;
    }

    const { data: user, error } = await supabaseAdmin
      .from("telegram_users")
      .select("id")
      .eq("telegram_id", String(telegramUser.id))
      .maybeSingle();

    if (error || !user) {
      return null;
    }

    return user;
  } catch {
    return null;
  }
}

// Получение других участников помещения
export async function GET(request: NextRequest) {
  try {
    const initData = request.nextUrl.searchParams.get("initData");

    const currentUser = await getCurrentUser(initData);

    if (!currentUser) {
      return NextResponse.json(
        { error: "Не удалось проверить пользователя Telegram" },
        { status: 401 }
      );
    }

    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("unit_members")
        .select("unit_id")
        .eq("telegram_user_id", currentUser.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      throw membershipError;
    }

    if (!membership) {
      return NextResponse.json({
        success: true,
        members: [],
      });
    }

    const { data: otherMembers, error: membersError } =
      await supabaseAdmin
        .from("unit_members")
        .select("id, telegram_user_id, created_at")
        .eq("unit_id", membership.unit_id)
        .eq("status", "active")
        .neq("telegram_user_id", currentUser.id);

    if (membersError) {
      throw membersError;
    }

    const members = await Promise.all(
      (otherMembers ?? []).map(async (member) => {
        const { data: telegramUser, error: userError } =
          await supabaseAdmin
            .from("telegram_users")
            .select("first_name")
            .eq("id", member.telegram_user_id)
            .maybeSingle();

        if (userError) {
          throw userError;
        }

        return {
          id: member.id,
          firstName: telegramUser?.first_name ?? "Жилец",
          createdAt: member.created_at,
        };
      })
    );

    return NextResponse.json({
      success: true,
      members,
    });
  } catch (error) {
    console.error("GET /api/unit/members error:", error);

    return NextResponse.json(
      { error: "Не удалось загрузить участников помещения" },
      { status: 500 }
    );
  }
}

// Удаление другого участника помещения
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();

    const currentUser = await getCurrentUser(body.initData);
    const memberId = Number(body.memberId);

    if (!currentUser) {
      return NextResponse.json(
        { error: "Не удалось проверить пользователя Telegram" },
        { status: 401 }
      );
    }

    if (!Number.isInteger(memberId) || memberId <= 0) {
      return NextResponse.json(
        { error: "Некорректный участник" },
        { status: 400 }
      );
    }

    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("unit_members")
        .select("unit_id")
        .eq("telegram_user_id", currentUser.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      throw membershipError;
    }

    if (!membership) {
      return NextResponse.json(
        { error: "Вы не привязаны к помещению" },
        { status: 403 }
      );
    }

    const { data: targetMember, error: targetError } =
      await supabaseAdmin
        .from("unit_members")
        .select("id, unit_id, telegram_user_id, status")
        .eq("id", memberId)
        .eq("status", "active")
        .maybeSingle();

    if (targetError) {
      throw targetError;
    }

    if (!targetMember) {
      return NextResponse.json(
        { error: "Участник не найден" },
        { status: 404 }
      );
    }

    if (targetMember.telegram_user_id === currentUser.id) {
      return NextResponse.json(
        { error: "Нельзя удалить самого себя этим способом" },
        { status: 400 }
      );
    }

    if (targetMember.unit_id !== membership.unit_id) {
      return NextResponse.json(
        { error: "Этот участник не относится к вашему помещению" },
        { status: 403 }
      );
    }

    // Получаем данные помещения для журнала
    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("unit_type, unit_number")
      .eq("id", membership.unit_id)
      .maybeSingle();

    if (unitError) {
      throw unitError;
    }

    if (!unit) {
      throw new Error("Помещение не найдено");
    }

    // Получаем имя удаляемого участника
    const { data: removedUser, error: removedUserError } =
      await supabaseAdmin
        .from("telegram_users")
        .select("first_name")
        .eq("id", targetMember.telegram_user_id)
        .maybeSingle();

    if (removedUserError) {
      throw removedUserError;
    }

    // Удаляем привязку
    const { error: deleteError } = await supabaseAdmin
      .from("unit_members")
      .delete()
      .eq("id", memberId)
      .eq("unit_id", membership.unit_id)
      .eq("status", "active");

    if (deleteError) {
      throw deleteError;
    }

    // Записываем удаление в журнал
    const { error: logError } = await supabaseAdmin
      .from("logs")
      .insert({
        actor_type: "resident",
        telegram_user_id: currentUser.id,
        unit_id: membership.unit_id,
        action: "unit_member_removed",
        details: {
          removedTelegramUserId: targetMember.telegram_user_id,
          removedFirstName: removedUser?.first_name ?? "Жилец",
          unitType: unit.unit_type,
          unitNumber: unit.unit_number,
        },
      });

    if (logError) {
      console.error("Ошибка записи удаления в журнал:", logError);
    }

    return NextResponse.json({
      success: true,
      message: "Участник удалён из помещения",
    });
  } catch (error) {
    console.error("DELETE /api/unit/members error:", error);

    return NextResponse.json(
      { error: "Не удалось удалить участника" },
      { status: 500 }
    );
  }
}