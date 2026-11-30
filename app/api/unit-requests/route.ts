import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

export const runtime = "nodejs";

const NOTIFICATION_ADMIN_ID = "104613886";

type TelegramUser = {
  id: number;
};

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function sendAdminNotification(message: string) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    console.error("Не настроен TELEGRAM_BOT_TOKEN");
    return;
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chat_id: NOTIFICATION_ADMIN_ID,
          text: message,
          parse_mode: "HTML",
        }),
      }
    );

    const result = await response.json();

    if (!response.ok || !result.ok) {
      console.error("Не удалось отправить уведомление:", result);
    }
  } catch (error) {
    console.error("Ошибка отправки уведомления:", error);
  }
}

function getUnitName(unitType: string, unitNumber: number) {
  return `${unitType === "flat" ? "Квартира" : "Апартаменты"} №${unitNumber}`;
}

async function getTelegramUser(initData: unknown) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken || typeof initData !== "string" || !initData) {
      return null;
    }

    validate(initData, botToken, { expiresIn: 3600 });

    const parsed = parse(initData);
    const user = parsed.user as TelegramUser | undefined;

    if (!user?.id) {
      return null;
    }

    const { data: currentUser, error } = await supabaseAdmin
      .from("telegram_users")
      .select("id, telegram_id, username, first_name, last_name")
      .eq("telegram_id", String(user.id))
      .maybeSingle();

    if (error) {
      throw error;
    }

    return currentUser;
  } catch (error) {
    console.error("Ошибка проверки Telegram:", error);
    return null;
  }
}

// Получить ожидающие заявки для помещений текущего пользователя
export async function GET(request: NextRequest) {
  try {
    const initData = request.nextUrl.searchParams.get("initData");
    const currentUser = await getTelegramUser(initData);

    if (!currentUser) {
      return NextResponse.json(
        { error: "Не удалось проверить пользователя Telegram" },
        { status: 401 }
      );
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

    const unitIds = [
      ...new Set((memberships ?? []).map((item) => item.unit_id)),
    ];

    if (unitIds.length === 0) {
      return NextResponse.json({ requests: [] });
    }

    const [telegramResult, maxResult] = await Promise.all([
      supabaseAdmin
        .from("unit_members")
        .select("id, unit_id, telegram_user_id, created_at")
        .in("unit_id", unitIds)
        .eq("status", "pending"),

      supabaseAdmin
        .from("max_unit_members")
        .select("id, unit_id, max_user_id, created_at")
        .in("unit_id", unitIds)
        .eq("status", "pending"),
    ]);

    if (telegramResult.error) {
      throw telegramResult.error;
    }

    if (maxResult.error) {
      throw maxResult.error;
    }

    const telegramRequests = await Promise.all(
      (telegramResult.data ?? []).map(async (item) => {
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

        if (unitResult.error) throw unitResult.error;
        if (senderResult.error) throw senderResult.error;

        return {
          id: item.id,
          platform: "telegram",
          unitId: item.unit_id,
          unitType: unitResult.data?.unit_type ?? null,
          unitNumber: unitResult.data?.unit_number ?? null,
          firstName: senderResult.data?.first_name ?? "Жилец",
          createdAt: item.created_at,
        };
      })
    );

    const maxRequests = await Promise.all(
      (maxResult.data ?? []).map(async (item) => {
        const [unitResult, senderResult] = await Promise.all([
          supabaseAdmin
            .from("units")
            .select("unit_type, unit_number")
            .eq("id", item.unit_id)
            .maybeSingle(),

          supabaseAdmin
            .from("max_users")
            .select("first_name")
            .eq("id", item.max_user_id)
            .maybeSingle(),
        ]);

        if (unitResult.error) throw unitResult.error;
        if (senderResult.error) throw senderResult.error;

        return {
          id: item.id,
          platform: "max",
          unitId: item.unit_id,
          unitType: unitResult.data?.unit_type ?? null,
          unitNumber: unitResult.data?.unit_number ?? null,
          firstName: senderResult.data?.first_name ?? "Жилец",
          createdAt: item.created_at,
        };
      })
    );

    return NextResponse.json({
      requests: [...telegramRequests, ...maxRequests],
    });
  } catch (error) {
    console.error("GET /api/unit-requests error:", error);

    return NextResponse.json(
      { error: "Не удалось загрузить заявки" },
      { status: 500 }
    );
  }
}

// Подтвердить или отклонить заявку любой платформы
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const currentUser = await getTelegramUser(body?.initData);
    const requestId = Number(body?.requestId);
    const action = body?.action;
    const platform = body?.platform;

    if (
      !currentUser ||
      !Number.isInteger(requestId) ||
      requestId <= 0 ||
      !["telegram", "max"].includes(platform)
    ) {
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

    // Проверяем активную привязку Telegram-пользователя
    const { data: memberships, error: membershipsError } =
      await supabaseAdmin
        .from("unit_members")
        .select("unit_id")
        .eq("telegram_user_id", currentUser.id)
        .eq("status", "active");

    if (membershipsError) {
      throw membershipsError;
    }

    const activeUnitIds = [
      ...new Set((memberships ?? []).map((item) => item.unit_id)),
    ];

    if (activeUnitIds.length === 0) {
      return NextResponse.json(
        { error: "У вас нет прав для обработки этой заявки" },
        { status: 403 }
      );
    }

    // Ищем заявку строго в таблице указанной платформы
    let pendingRequest:
      | {
          id: number;
          unit_id: number;
          telegram_user_id?: number;
          max_user_id?: number;
        }
      | null = null;

    if (platform === "telegram") {
      const { data, error } = await supabaseAdmin
        .from("unit_members")
        .select("id, unit_id, telegram_user_id")
        .eq("id", requestId)
        .eq("status", "pending")
        .maybeSingle();

      if (error) throw error;
      pendingRequest = data;
    } else {
      const { data, error } = await supabaseAdmin
        .from("max_unit_members")
        .select("id, unit_id, max_user_id")
        .eq("id", requestId)
        .eq("status", "pending")
        .maybeSingle();

      if (error) throw error;
      pendingRequest = data;
    }

    if (!pendingRequest) {
      return NextResponse.json(
        { error: "Заявка не найдена или уже обработана" },
        { status: 404 }
      );
    }

    if (!activeUnitIds.includes(pendingRequest.unit_id)) {
      return NextResponse.json(
        { error: "У вас нет прав для обработки этой заявки" },
        { status: 403 }
      );
    }

    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("unit_type, unit_number")
      .eq("id", pendingRequest.unit_id)
      .maybeSingle();

    if (unitError) throw unitError;

    if (!unit) {
      return NextResponse.json(
        { error: "Помещение не найдено" },
        { status: 404 }
      );
    }

    // Получаем данные заявителя для уведомления
    let applicantName = "Жилец";
    let applicantUsername = "";
    let applicantId = "";

    if (platform === "telegram" && pendingRequest.telegram_user_id) {
      const { data: applicant, error } = await supabaseAdmin
        .from("telegram_users")
        .select("first_name, last_name, username, telegram_id")
        .eq("id", pendingRequest.telegram_user_id)
        .maybeSingle();

      if (error) throw error;

      if (applicant) {
        applicantName =
          [applicant.first_name, applicant.last_name]
            .filter(Boolean)
            .join(" ") || "Жилец";
        applicantUsername = applicant.username || "";
        applicantId = String(applicant.telegram_id || "");
      }
    } else if (platform === "max" && pendingRequest.max_user_id) {
      const { data: applicant, error } = await supabaseAdmin
        .from("max_users")
        .select("first_name, last_name, username, max_id")
        .eq("id", pendingRequest.max_user_id)
        .maybeSingle();

      if (error) throw error;

      if (applicant) {
        applicantName =
          [applicant.first_name, applicant.last_name]
            .filter(Boolean)
            .join(" ") || "Жилец";
        applicantUsername = applicant.username || "";
        applicantId = String(applicant.max_id || "");
      }
    }

    const table =
      platform === "telegram" ? "unit_members" : "max_unit_members";

    if (action === "approve") {
      const { data: updatedRows, error: updateError } =
        await supabaseAdmin
          .from(table)
          .update({ status: "active" })
          .eq("id", requestId)
          .eq("unit_id", pendingRequest.unit_id)
          .eq("status", "pending")
          .select("id");

      if (updateError) throw updateError;

      if (!updatedRows || updatedRows.length === 0) {
        return NextResponse.json(
          { error: "Заявка уже обработана" },
          { status: 409 }
        );
      }
    } else {
      const { data: deletedRows, error: deleteError } =
        await supabaseAdmin
          .from(table)
          .delete()
          .eq("id", requestId)
          .eq("unit_id", pendingRequest.unit_id)
          .eq("status", "pending")
          .select("id");

      if (deleteError) throw deleteError;

      if (!deletedRows || deletedRows.length === 0) {
        return NextResponse.json(
          { error: "Заявка уже обработана" },
          { status: 409 }
        );
      }
    }

    const logDetails = {
      platform,
      membershipId: requestId,
      unitType: unit.unit_type,
      unitNumber: unit.unit_number,
      ...(platform === "telegram"
        ? {
            approvedOrRejectedTelegramUserId:
              pendingRequest.telegram_user_id,
          }
        : {
            approvedOrRejectedMaxUserId: pendingRequest.max_user_id,
          }),
    };

    const { error: logError } = await supabaseAdmin.from("logs").insert({
      actor_type: "resident",
      telegram_user_id: currentUser.id,
      unit_id: pendingRequest.unit_id,
      action:
        action === "approve"
          ? "unit_member_approved"
          : "unit_member_request_rejected",
      details: logDetails,
    });

    if (logError) {
      console.error("Ошибка записи в журнал:", logError);
    }

    // Формируем уведомление создателю
    const actorName =
      [currentUser.first_name, currentUser.last_name]
        .filter(Boolean)
        .join(" ") || "Жилец";

    const actorUsername = currentUser.username
      ? `@${currentUser.username}`
      : "не указан";

    const notification = [
      action === "approve"
        ? "✅ <b>ЗАЯВКА НА ПРИВЯЗКУ ПОДТВЕРЖДЕНА</b>"
        : "❌ <b>ЗАЯВКА НА ПРИВЯЗКУ ОТКЛОНЕНА</b>",
      "",
      `🏠 Помещение: ${getUnitName(unit.unit_type, unit.unit_number)}`,
      `📱 Платформа заявителя: ${platform === "telegram" ? "Telegram" : "MAX"}`,
      "",
      `👤 Заявитель: ${escapeHtml(applicantName)}`,
      applicantId ? `🔹 ID: ${escapeHtml(applicantId)}` : "",
      applicantUsername
        ? `🔹 Аккаунт: @${escapeHtml(applicantUsername)}`
        : "",
      "",
      `🛡 Обработал заявку: ${escapeHtml(actorName)}`,
      `🔹 Telegram: ${escapeHtml(actorUsername)}`,
    ]
      .filter(Boolean)
      .join("\n");

    await sendAdminNotification(notification);

    return NextResponse.json({
      success: true,
      message:
        action === "approve"
          ? "Заявка подтверждена"
          : "Заявка отклонена",
    });
  } catch (error) {
    console.error("POST /api/unit-requests error:", error);

    return NextResponse.json(
      { error: "Не удалось обработать заявку" },
      { status: 500 }
    );
  }
}
