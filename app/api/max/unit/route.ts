import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

const NOTIFICATION_ADMIN_ID = "104613886";

const LETTERED_APARTMENTS = [10, 14, 22, 39, 43];
const APARTMENT_LETTER = "А";

// Защита текста для Telegram HTML.
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Отправка уведомления создателю в Telegram.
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

// Формирование имени помещения.
function getUnitName(
  unitType: string,
  unitNumber: number,
  unitLetter = ""
): string {
  const name = unitType === "flat" ? "Квартира" : "Апартаменты";

  return `${name} №${unitNumber}${unitLetter}`;
}

// Отправка личного сообщения жильцу в Telegram.
async function sendTelegramResidentNotification(
  telegramId: string | number,
  message: string
) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    console.error(
      "Не удалось уведомить первого жильца: не настроен TELEGRAM_BOT_TOKEN"
    );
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
          chat_id: telegramId,
          text: message,
        }),
      }
    );

    const result = await response.json();

    if (!response.ok || !result.ok) {
      console.error(
        "Не удалось отправить уведомление первому жильцу в Telegram:",
        result
      );
    }
  } catch (error) {
    console.error(
      "Ошибка отправки уведомления первому жильцу в Telegram:",
      error
    );
  }
}

// Отправка личного сообщения жильцу в MAX.
async function sendMaxResidentNotification(
  maxId: string | number,
  message: string
) {
  const botToken = process.env.MAX_BOT_TOKEN;

  if (!botToken) {
    console.error(
      "Не удалось уведомить первого жильца: не настроен MAX_BOT_TOKEN"
    );
    return;
  }

  try {
    const response = await fetch(
      `https://platform-api2.max.ru/messages?user_id=${encodeURIComponent(
        String(maxId)
      )}`,
      {
        method: "POST",
        headers: {
          Authorization: botToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: message,
        }),
      }
    );

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      console.error(
        "Не удалось отправить уведомление первому жильцу в MAX:",
        result
      );
    }
  } catch (error) {
    console.error(
      "Ошибка отправки уведомления первому жильцу в MAX:",
      error
    );
  }
}

// Уведомление первого жильца о новой заявке.
// Определяет мессенджер по существующей активной привязке.
async function notifyActiveResident(
  unitId: number,
  unitName: string
) {
  try {
    // Ищем первого жильца в Telegram.
    const { data: telegramMembership, error: telegramError } =
      await supabaseAdmin
        .from("unit_members")
        .select("telegram_user_id")
        .eq("unit_id", unitId)
        .eq("status", "active")
        .maybeSingle();

    if (telegramError) {
      console.error(
        "Ошибка поиска первого жильца в Telegram:",
        telegramError
      );
    }

    // Ищем первого жильца в MAX.
    const { data: maxMembership, error: maxError } =
      await supabaseAdmin
        .from("max_unit_members")
        .select("max_user_id")
        .eq("unit_id", unitId)
        .eq("status", "active")
        .maybeSingle();

    if (maxError) {
      console.error(
        "Ошибка поиска первого жильца в MAX:",
        maxError
      );
    }

    const message =
      `У вас новый запрос на привязку к помещению ${unitName}. ` +
      "Чтобы принять или отклонить запрос, перейдите в «Мой профиль».";

    // Первый жилец зарегистрирован в Telegram.
    if (telegramMembership?.telegram_user_id) {
      const { data: telegramUser, error: telegramUserError } =
        await supabaseAdmin
          .from("telegram_users")
          .select("telegram_id")
          .eq("id", telegramMembership.telegram_user_id)
          .maybeSingle();

      if (telegramUserError) {
        console.error(
          "Ошибка получения Telegram ID первого жильца:",
          telegramUserError
        );
      }

      if (telegramUser?.telegram_id) {
        await sendTelegramResidentNotification(
          telegramUser.telegram_id,
          message
        );
        return;
      }
    }

    // Первый жилец зарегистрирован в MAX.
    if (maxMembership?.max_user_id) {
      const { data: maxUser, error: maxUserError } =
        await supabaseAdmin
          .from("max_users")
          .select("max_id")
          .eq("id", maxMembership.max_user_id)
          .maybeSingle();

      if (maxUserError) {
        console.error(
          "Ошибка получения MAX ID первого жильца:",
          maxUserError
        );
      }

      if (maxUser?.max_id) {
        await sendMaxResidentNotification(
          maxUser.max_id,
          message
        );
        return;
      }
    }

    console.error(
      "Не удалось определить мессенджер первого жильца для уведомления. Unit ID:",
      unitId
    );
  } catch (error) {
    console.error(
      "Ошибка уведомления первого жильца о новой заявке:",
      error
    );
  }
}

// Формирование информации о пользователе MAX.
function getMaxUserInfo(user: {
  max_id: string;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
}) {
  const fullName = [user.first_name, user.last_name]
    .filter(Boolean)
    .join(" ");

  return [
    `👤 Пользователь: ${escapeHtml(fullName || "Не указано")}`,
    `🔹 MAX ID: ${escapeHtml(user.max_id)}`,
    `🔹 MAX: ${user.username ? `@${escapeHtml(user.username)}` : "не указан"}`,
  ].join("\n");
}

// Проверка MAX-пользователя.
async function getMaxUser(initData: unknown) {
  if (typeof initData !== "string" || !initData) {
    return null;
  }

  const maxData = validateMaxInitData(initData);

  const { data: user, error } = await supabaseAdmin
    .from("max_users")
    .select("id, max_id, first_name, last_name, username")
    .eq("max_id", String(maxData.id))
    .maybeSingle();

  if (error) {
    console.error("MAX user lookup error:", error);
    throw error;
  }

  if (!user) {
    return null;
  }

  return user;
}

// Запись события в общий журнал.
async function writeMaxUnitLog(params: {
  maxUserId: number;
  unitId: number;
  action: string;
  details?: Record<string, unknown>;
}) {
  const { error } = await supabaseAdmin.from("logs").insert({
    actor_type: "resident",
    max_user_id: params.maxUserId,
    unit_id: params.unitId,
    action: params.action,
    details: {
      ...params.details,
      source: "max",
    },
  });

  if (error) {
    console.error("MAX unit log error:", error);
    throw error;
  }
}

// Проверка текущей привязки MAX.
export async function GET(request: NextRequest) {
  try {
    const initData = request.nextUrl.searchParams.get("initData");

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

    const { data: membership, error } = await supabaseAdmin
      .from("max_unit_members")
      .select("id, unit_id, status, created_at")
      .eq("max_user_id", user.id)
      .in("status", ["active", "pending"])
      .maybeSingle();

    if (error) {
      console.error("MAX membership lookup error:", error);
      throw error;
    }

    if (!membership) {
      return NextResponse.json({
        success: true,
        user,
        membership: null,
      });
    }

    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("unit_type, unit_number, unit_letter")
      .eq("id", membership.unit_id)
      .single();

    if (unitError || !unit) {
      throw unitError || new Error("Помещение не найдено");
    }

    return NextResponse.json({
      success: true,
      user,
      membership: {
        id: membership.id,
        status: membership.status,
        unitId: membership.unit_id,
        unitType: unit.unit_type,
        unitNumber: unit.unit_number,
        unitLetter: unit.unit_letter || "",
        createdAt: membership.created_at,
      },
    });
  } catch (error) {
    console.error("MAX unit lookup error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить привязку MAX",
      },
      { status: 500 }
    );
  }
}

// Создание привязки MAX.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const {
      initData,
      unitType,
      unitNumber,
      unitLetter: requestedLetter,
    } = body;

    const number = Number(unitNumber);

    const unitLetter =
      typeof requestedLetter === "string"
        ? requestedLetter
        : "";

    if (
      typeof initData !== "string" ||
      !initData ||
      !["flat", "apartment"].includes(unitType) ||
      !Number.isInteger(number) ||
      number < 1 ||
      !["", APARTMENT_LETTER].includes(unitLetter)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Проверьте выбранное помещение",
        },
        { status: 400 }
      );
    }

    if (unitType === "flat") {
      if (number > 136 || unitLetter !== "") {
        return NextResponse.json(
          {
            success: false,
            error: "Такого помещения не существует",
          },
          { status: 400 }
        );
      }
    } else {
      if (unitLetter === "" && number > 56) {
        return NextResponse.json(
          {
            success: false,
            error: "Такого помещения не существует",
          },
          { status: 400 }
        );
      }

      if (
        unitLetter === APARTMENT_LETTER &&
        !LETTERED_APARTMENTS.includes(number)
      ) {
        return NextResponse.json(
          {
            success: false,
            error: "Такого помещения с литерой А не существует",
          },
          { status: 400 }
        );
      }
    }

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

    // Находим помещение с учётом литеры.
    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("id, unit_type, unit_number, unit_letter")
      .eq("unit_type", unitType)
      .eq("unit_number", number)
      .eq("unit_letter", unitLetter)
      .single();

    if (unitError || !unit) {
      console.error("MAX unit lookup error:", unitError);

      return NextResponse.json(
        {
          success: false,
          error: "Помещение не найдено",
        },
        { status: 404 }
      );
    }

    // Проверяем существующую привязку MAX-аккаунта.
    const { data: existing, error: existingError } =
      await supabaseAdmin
        .from("max_unit_members")
        .select("id, status, unit_id")
        .eq("max_user_id", user.id)
        .in("status", ["active", "pending"])
        .maybeSingle();

    if (existingError) {
      throw existingError;
    }

    if (existing) {
      if (existing.unit_id === unit.id) {
        return NextResponse.json({
          success: true,
          status: existing.status,
          message:
            existing.status === "active"
              ? "Ваш аккаунт уже привязан к этому помещению"
              : "Ваша заявка уже ожидает подтверждения",
        });
      }

      return NextResponse.json(
        {
          success: false,
          error: "Ваш аккаунт уже связан с другим помещением",
        },
        { status: 409 }
      );
    }

    // Считаем активные и ожидающие привязки Telegram.
    const { count: telegramCount, error: telegramCountError } =
      await supabaseAdmin
        .from("unit_members")
        .select("id", { count: "exact", head: true })
        .eq("unit_id", unit.id)
        .in("status", ["active", "pending"]);

    if (telegramCountError) {
      throw telegramCountError;
    }

    // Считаем активные и ожидающие привязки MAX.
    const { count: maxCount, error: maxCountError } =
      await supabaseAdmin
        .from("max_unit_members")
        .select("id", { count: "exact", head: true })
        .eq("unit_id", unit.id)
        .in("status", ["active", "pending"]);

    if (maxCountError) {
      throw maxCountError;
    }

    const totalCount =
      (telegramCount ?? 0) + (maxCount ?? 0);

    if (totalCount >= 2) {
      return NextResponse.json(
        {
          success: false,
          error: "К этому помещению уже привязаны два аккаунта",
        },
        { status: 409 }
      );
    }

    const status = totalCount === 0 ? "active" : "pending";

    // SQL-триггер дополнительно проверяет общий лимит.
    const { data: inserted, error: insertError } =
      await supabaseAdmin
        .from("max_unit_members")
        .insert({
          unit_id: unit.id,
          max_user_id: user.id,
          status,
        })
        .select("id")
        .single();

    if (insertError) {
      console.error("MAX binding insert error:", insertError);

      return NextResponse.json(
        {
          success: false,
          error: insertError.message.includes("два аккаунта")
            ? "К этому помещению уже привязаны два аккаунта"
            : "Не удалось создать привязку. Возможно, аккаунт уже связан с другим помещением.",
        },
        { status: 409 }
      );
    }

    await writeMaxUnitLog({
      maxUserId: user.id,
      unitId: unit.id,
      action:
        status === "active"
          ? "unit_binding_created"
          : "unit_binding_requested",
      details: {
        unitType,
        unitNumber: number,
        unitLetter,
        membershipStatus: status,
        membershipId: inserted.id,
      },
    });

    const unitName = getUnitName(
      unit.unit_type,
      unit.unit_number,
      unit.unit_letter
    );

    // Уведомляем первого жильца, только если создана ожидающая заявка.
    if (status === "pending") {
      await notifyActiveResident(unit.id, unitName);
    }

    // Уведомляем создателя.
    const notification = [
      status === "active"
        ? "🔗 <b>НОВАЯ ПРИВЯЗКА ПОМЕЩЕНИЯ ЧЕРЕЗ MAX</b>"
        : "📩 <b>НОВАЯ ЗАЯВКА НА ПРИВЯЗКУ ЧЕРЕЗ MAX</b>",
      "",
      getMaxUserInfo(user),
      `🏠 Помещение: ${unitName}`,
      "",
      status === "active"
        ? "✅ Аккаунт автоматически привязан к помещению."
        : "⏳ Заявка ожидает подтверждения первого жильца.",
    ].join("\n");

    await sendAdminNotification(notification);

    return NextResponse.json({
      success: true,
      status,
      message:
        status === "active"
          ? "Помещение успешно привязано к вашему аккаунту"
          : "Заявка отправлена. Ожидается подтверждение первого жильца",
    });
  } catch (error) {
    console.error("MAX unit binding error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось создать привязку MAX",
      },
      { status: 500 }
    );
  }
}

// Отвязка текущего MAX-аккаунта.
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();

    const user = await getMaxUser(body?.initData);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить пользователя MAX",
        },
        { status: 401 }
      );
    }

    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("max_unit_members")
        .select("id, unit_id, status")
        .eq("max_user_id", user.id)
        .in("status", ["active", "pending"])
        .maybeSingle();

    if (membershipError) {
      throw membershipError;
    }

    if (!membership) {
      return NextResponse.json({
        success: true,
        message: "Ваш аккаунт уже не привязан к помещению",
      });
    }

    if (membership.status === "active") {
      // Проверяем ожидающие заявки Telegram.
      const {
        count: telegramPendingCount,
        error: telegramPendingError,
      } = await supabaseAdmin
        .from("unit_members")
        .select("id", { count: "exact", head: true })
        .eq("unit_id", membership.unit_id)
        .eq("status", "pending");

      if (telegramPendingError) {
        throw telegramPendingError;
      }

      // Проверяем ожидающие заявки MAX.
      const { count: maxPendingCount, error: maxPendingError } =
        await supabaseAdmin
          .from("max_unit_members")
          .select("id", { count: "exact", head: true })
          .eq("unit_id", membership.unit_id)
          .eq("status", "pending");

      if (maxPendingError) {
        throw maxPendingError;
      }

      const totalPending =
        (telegramPendingCount ?? 0) + (maxPendingCount ?? 0);

      if (totalPending > 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Сначала подтвердите или отклоните ожидающую заявку второго жильца.",
          },
          { status: 409 }
        );
      }
    }

    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("unit_type, unit_number, unit_letter")
      .eq("id", membership.unit_id)
      .single();

    if (unitError || !unit) {
      throw unitError || new Error("Помещение не найдено");
    }

    // Удаляем только собственную привязку.
    const { data: deleted, error: deleteError } =
      await supabaseAdmin
        .from("max_unit_members")
        .delete()
        .eq("id", membership.id)
        .eq("max_user_id", user.id)
        .select("id");

    if (deleteError) {
      throw deleteError;
    }

    if (!deleted || deleted.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Привязка уже удалена или изменилась. Обновите страницу.",
        },
        { status: 409 }
      );
    }

    await writeMaxUnitLog({
      maxUserId: user.id,
      unitId: membership.unit_id,
      action: "unit_unbound",
      details: {
        unitType: unit.unit_type,
        unitNumber: unit.unit_number,
        unitLetter: unit.unit_letter || "",
        previousStatus: membership.status,
      },
    });

    // Уведомляем создателя об отвязке.
    const notification = [
      "🔓 <b>ОТВЯЗКА ПОМЕЩЕНИЯ ЧЕРЕЗ MAX</b>",
      "",
      getMaxUserInfo(user),
      `🏠 Помещение: ${getUnitName(
        unit.unit_type,
        unit.unit_number,
        unit.unit_letter
      )}`,
      `📌 Предыдущий статус: ${
        membership.status === "active"
          ? "подтверждённая привязка"
          : "ожидающая заявка"
      }`,
      "",
      "Пользователь отвязал свой MAX-аккаунт от помещения.",
    ].join("\n");

    await sendAdminNotification(notification);

    return NextResponse.json({
      success: true,
      message: "Ваш аккаунт отвязан от помещения",
    });
  } catch (error) {
    console.error("MAX unit unbinding error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось отвязать помещение MAX",
      },
      { status: 500 }
    );
  }
}
