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

// Получение других участников помещения — Telegram и MAX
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

    const [telegramResult, maxResult] = await Promise.all([
      supabaseAdmin
        .from("unit_members")
        .select("id, telegram_user_id, created_at")
        .eq("unit_id", membership.unit_id)
        .eq("status", "active")
        .neq("telegram_user_id", currentUser.id),

      supabaseAdmin
        .from("max_unit_members")
        .select("id, max_user_id, created_at")
        .eq("unit_id", membership.unit_id)
        .eq("status", "active"),
    ]);

    if (telegramResult.error) {
      throw telegramResult.error;
    }

    if (maxResult.error) {
      throw maxResult.error;
    }

    const telegramMembers = await Promise.all(
      (telegramResult.data ?? []).map(async (member) => {
        const { data: user, error } = await supabaseAdmin
          .from("telegram_users")
          .select("first_name")
          .eq("id", member.telegram_user_id)
          .maybeSingle();

        if (error) {
          throw error;
        }

        return {
          id: member.id,
          platform: "telegram",
          firstName: user?.first_name ?? "Жилец",
          createdAt: member.created_at,
        };
      })
    );

    const maxMembers = await Promise.all(
      (maxResult.data ?? []).map(async (member) => {
        const { data: user, error } = await supabaseAdmin
          .from("max_users")
          .select("first_name")
          .eq("id", member.max_user_id)
          .maybeSingle();

        if (error) {
          throw error;
        }

        return {
          id: member.id,
          platform: "max",
          firstName: user?.first_name ?? "Жилец",
          createdAt: member.created_at,
        };
      })
    );

    return NextResponse.json({
      success: true,
      members: [...telegramMembers, ...maxMembers],
    });
  } catch (error) {
    console.error("GET /api/unit/members error:", error);

    return NextResponse.json(
      { error: "Не удалось загрузить участников помещения" },
      { status: 500 }
    );
  }
}

// Удаление другого участника — Telegram или MAX
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();

    const currentUser = await getCurrentUser(body?.initData);
    const memberId = Number(body?.memberId);
    const memberPlatform = body?.memberPlatform;

    if (!currentUser) {
      return NextResponse.json(
        { error: "Не удалось проверить пользователя Telegram" },
        { status: 401 }
      );
    }

    if (
      !Number.isInteger(memberId) ||
      memberId <= 0 ||
      !["telegram", "max"].includes(memberPlatform)
    ) {
      return NextResponse.json(
        { error: "Некорректные данные участника" },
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

    let removedFirstName = "Жилец";
    let removedTelegramUserId: number | null = null;
    let removedMaxUserId: number | null = null;

    if (memberPlatform === "telegram") {
      const { data: target, error } = await supabaseAdmin
        .from("unit_members")
        .select("id, unit_id, telegram_user_id")
        .eq("id", memberId)
        .eq("status", "active")
        .maybeSingle();

      if (error) {
        throw error;
      }

      if (!target) {
        return NextResponse.json(
          { error: "Участник не найден или уже удалён" },
          { status: 404 }
        );
      }

      if (target.telegram_user_id === currentUser.id) {
        return NextResponse.json(
          { error: "Нельзя удалить самого себя этим способом" },
          { status: 400 }
        );
      }

      if (target.unit_id !== membership.unit_id) {
        return NextResponse.json(
          { error: "Этот участник не относится к вашему помещению" },
          { status: 403 }
        );
      }

      const { data: removedUser, error: userError } = await supabaseAdmin
        .from("telegram_users")
        .select("first_name")
        .eq("id", target.telegram_user_id)
        .maybeSingle();

      if (userError) {
        throw userError;
      }

      removedFirstName = removedUser?.first_name ?? "Жилец";
      removedTelegramUserId = target.telegram_user_id;

      const { data: deletedRows, error: deleteError } =
        await supabaseAdmin
          .from("unit_members")
          .delete()
          .eq("id", memberId)
          .eq("unit_id", membership.unit_id)
          .eq("status", "active")
          .select("id");

      if (deleteError) {
        throw deleteError;
      }

      if (!deletedRows || deletedRows.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Участник уже удалён или его привязка изменилась",
          },
          { status: 409 }
        );
      }
    } else {
      const { data: target, error } = await supabaseAdmin
        .from("max_unit_members")
        .select("id, unit_id, max_user_id")
        .eq("id", memberId)
        .eq("status", "active")
        .maybeSingle();

      if (error) {
        throw error;
      }

      if (!target) {
        return NextResponse.json(
          { error: "Участник не найден или уже удалён" },
          { status: 404 }
        );
      }

      if (target.unit_id !== membership.unit_id) {
        return NextResponse.json(
          { error: "Этот участник не относится к вашему помещению" },
          { status: 403 }
        );
      }

      const { data: removedUser, error: userError } = await supabaseAdmin
        .from("max_users")
        .select("first_name")
        .eq("id", target.max_user_id)
        .maybeSingle();

      if (userError) {
        throw userError;
      }

      removedFirstName = removedUser?.first_name ?? "Жилец";
      removedMaxUserId = target.max_user_id;

      const { data: deletedRows, error: deleteError } =
        await supabaseAdmin
          .from("max_unit_members")
          .delete()
          .eq("id", memberId)
          .eq("unit_id", membership.unit_id)
          .eq("status", "active")
          .select("id");

      if (deleteError) {
        throw deleteError;
      }

      if (!deletedRows || deletedRows.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Участник уже удалён или его привязка изменилась",
          },
          { status: 409 }
        );
      }
    }

    const { error: logError } = await supabaseAdmin.from("logs").insert({
      actor_type: "resident",
      telegram_user_id: currentUser.id,
      unit_id: membership.unit_id,
      action: "unit_member_removed",
      details: {
        removedPlatform: memberPlatform,
        removedTelegramUserId,
        removedMaxUserId,
        removedFirstName,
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
