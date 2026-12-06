import { NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";
import { checkTelegramGroupMembership } from "@/app/lib/telegram-group";

import * as tls from "node:tls";
import * as https from "node:https";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, isAbsolute } from "node:path";

export const runtime = "nodejs";

const NOTIFICATION_ADMIN_ID = "104613886";

const LETTERED_APARTMENTS = [10, 14, 22, 39, 43];
const APARTMENT_LETTER = "А";

// =====================================================
// HTTPS AGENT ДЛЯ MAX С ДОПОЛНИТЕЛЬНЫМИ СЕРТИФИКАТАМИ
// =====================================================

let maxHttpsAgent: https.Agent | null = null;

function getMaxHttpsAgent(): https.Agent {
  if (maxHttpsAgent) {
    return maxHttpsAgent;
  }

  const caSetting =
    process.env.NODE_EXTRA_CA_CERTS ||
    "./certs/russian_trusted_ca_bundle.crt";

  const caResolved = isAbsolute(caSetting)
    ? caSetting
    : resolve(process.cwd(), caSetting);

  if (!existsSync(caResolved)) {
    throw new Error(`CA-файл не найден: ${caResolved}`);
  }

  const caBundle = readFileSync(caResolved, "utf8");

  if (!caBundle.includes("-----BEGIN CERTIFICATE-----")) {
    throw new Error(
      `Файл CA не содержит PEM-сертификатов: ${caResolved}`
    );
  }

  const certificates = (
    caBundle.match(/-----BEGIN CERTIFICATE-----/g) || []
  ).length;

  if (certificates === 0) {
    throw new Error("В CA-файле не найдено сертификатов.");
  }

  console.log("[MAX HTTPS] Загружен файл сертификатов:", {
    path: caResolved,
    size: statSync(caResolved).size,
    certificates,
  });

  maxHttpsAgent = new https.Agent({
    keepAlive: true,
    ca: [...tls.rootCertificates, caBundle],
    rejectUnauthorized: true,
  });

  return maxHttpsAgent;
}

// =====================================================
// ЭКРАНИРОВАНИЕ HTML
// =====================================================

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// =====================================================
// УВЕДОМЛЕНИЕ АДМИНИСТРАТОРА В TELEGRAM
// =====================================================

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
      console.error(
        "[TELEGRAM ADMIN] Не удалось отправить уведомление:",
        result
      );
    }
  } catch (error) {
    console.error(
      "[TELEGRAM ADMIN] Ошибка отправки уведомления:",
      error
    );
  }
}

// =====================================================
// ЛИЧНОЕ УВЕДОМЛЕНИЕ ЖИЛЬЦА В TELEGRAM
// =====================================================

async function sendTelegramResidentNotification(
  telegramId: string | number,
  message: string
): Promise<boolean> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    console.error("[TELEGRAM RESIDENT] Не настроен TELEGRAM_BOT_TOKEN");
    return false;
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
        "[TELEGRAM RESIDENT] Ошибка отправки:",
        {
          telegramId: String(telegramId),
          status: response.status,
          result,
        }
      );

      return false;
    }

    console.log("[TELEGRAM RESIDENT] Уведомление отправлено:", {
      telegramId: String(telegramId),
    });

    return true;
  } catch (error) {
    console.error(
      "[TELEGRAM RESIDENT] Ошибка отправки:",
      error
    );

    return false;
  }
}

// =====================================================
// ЛИЧНОЕ УВЕДОМЛЕНИЕ ЖИЛЬЦА В MAX
// HTTPS REQUEST + CA-СЕРТИФИКАТЫ
// =====================================================

async function sendMaxResidentNotification(
  maxId: string | number,
  message: string
): Promise<boolean> {
  const botToken = process.env.MAX_BOT_TOKEN;

  if (!botToken) {
    console.error("[MAX RESIDENT] Не настроен MAX_BOT_TOKEN");
    return false;
  }

  try {
    const agent = getMaxHttpsAgent();

    const requestBody = JSON.stringify({
      text: message,
    });

    const responseData = await new Promise<{
      statusCode: number;
      body: string;
    }>((resolvePromise, rejectPromise) => {
      const request = https.request(
        {
          hostname: "platform-api2.max.ru",
          path: `/messages?user_id=${encodeURIComponent(
            String(maxId)
          )}`,
          method: "POST",
          agent,
          headers: {
            Authorization: botToken,
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(requestBody),
          },
          timeout: 20000,
        },
        (response) => {
          let responseBody = "";

          response.setEncoding("utf8");

          response.on("data", (chunk: string) => {
            responseBody += chunk;
          });

          response.on("end", () => {
            resolvePromise({
              statusCode: response.statusCode || 0,
              body: responseBody,
            });
          });

          response.on("error", rejectPromise);
        }
      );

      request.on("timeout", () => {
        request.destroy(
          new Error("Истекло время ожидания ответа MAX API")
        );
      });

      request.on("error", rejectPromise);

      request.write(requestBody);
      request.end();
    });

    let result: unknown = null;

    try {
      result = responseData.body
        ? JSON.parse(responseData.body)
        : null;
    } catch {
      result = responseData.body;
    }

    if (
      responseData.statusCode < 200 ||
      responseData.statusCode >= 300
    ) {
      console.error("[MAX RESIDENT] Сервер отклонил сообщение:", {
        maxId: String(maxId),
        status: responseData.statusCode,
        result,
      });

      return false;
    }

    console.log("[MAX RESIDENT] Уведомление отправлено:", {
      maxId: String(maxId),
      status: responseData.statusCode,
      result,
    });

    return true;
  } catch (error) {
    const cause =
      error instanceof Error
        ? (error as Error & { cause?: unknown }).cause
        : undefined;

    console.error("[MAX RESIDENT] Ошибка отправки:", {
      maxId: String(maxId),
      error:
        error instanceof Error
          ? {
              name: error.name,
              message: error.message,
              code: (error as NodeJS.ErrnoException).code,
            }
          : error,
      cause:
        cause instanceof Error
          ? {
              name: cause.name,
              message: cause.message,
              code: (cause as NodeJS.ErrnoException).code,
            }
          : cause,
    });

    return false;
  }
}

// =====================================================
// ПОИСК ПЕРВОГО АКТИВНОГО ЖИЛЬЦА
// TELEGRAM ИЛИ MAX
// =====================================================

type ActiveResident =
  | {
      platform: "telegram";
      id: string;
    }
  | {
      platform: "max";
      id: string;
    };

async function getActiveResident(
  unitId: number
): Promise<ActiveResident | null> {
  // Сначала проверяем Telegram.
  const {
    data: telegramMembership,
    error: telegramError,
  } = await supabaseAdmin
    .from("unit_members")
    .select("telegram_user_id")
    .eq("unit_id", unitId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (telegramError) {
    console.error(
      "[UNIT NOTIFICATION] Ошибка поиска активного Telegram-жильца:",
      telegramError
    );
  }

  if (telegramMembership?.telegram_user_id) {
    const {
      data: telegramUser,
      error: telegramUserError,
    } = await supabaseAdmin
      .from("telegram_users")
      .select("telegram_id")
      .eq("id", telegramMembership.telegram_user_id)
      .maybeSingle();

    if (telegramUserError) {
      console.error(
        "[UNIT NOTIFICATION] Ошибка получения Telegram ID:",
        telegramUserError
      );
    }

    if (telegramUser?.telegram_id) {
      return {
        platform: "telegram",
        id: String(telegramUser.telegram_id),
      };
    }
  }

  // Если активного Telegram-жильца нет, проверяем MAX.
  const {
    data: maxMembership,
    error: maxError,
  } = await supabaseAdmin
    .from("max_unit_members")
    .select("max_user_id")
    .eq("unit_id", unitId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (maxError) {
    console.error(
      "[UNIT NOTIFICATION] Ошибка поиска активного MAX-жильца:",
      maxError
    );
  }

  if (maxMembership?.max_user_id) {
    const {
      data: maxUser,
      error: maxUserError,
    } = await supabaseAdmin
      .from("max_users")
      .select("max_id")
      .eq("id", maxMembership.max_user_id)
      .maybeSingle();

    if (maxUserError) {
      console.error(
        "[UNIT NOTIFICATION] Ошибка получения MAX ID:",
        maxUserError
      );
    }

    if (maxUser?.max_id) {
      return {
        platform: "max",
        id: String(maxUser.max_id),
      };
    }
  }

  console.error(
    "[UNIT NOTIFICATION] Активный получатель не найден:",
    { unitId }
  );

  return null;
}

// =====================================================
// УНИВЕРСАЛЬНОЕ УВЕДОМЛЕНИЕ ПЕРВОГО ЖИЛЬЦА
// =====================================================

async function notifyActiveResident(
  unitId: number,
  message: string
): Promise<boolean> {
  try {
    const resident = await getActiveResident(unitId);

    if (!resident) {
      return false;
    }

    console.log("[UNIT NOTIFICATION] Найден активный жилец:", {
      unitId,
      platform: resident.platform,
      recipientId: resident.id,
    });

    if (resident.platform === "telegram") {
      return await sendTelegramResidentNotification(
        resident.id,
        message
      );
    }

    return await sendMaxResidentNotification(
      resident.id,
      message
    );
  } catch (error) {
    console.error(
      "[UNIT NOTIFICATION] Ошибка уведомления активного жильца:",
      error
    );

    return false;
  }
}

// =====================================================
// УВЕДОМЛЕНИЕ О НОВОЙ ЗАЯВКЕ
// =====================================================

async function notifyActiveResidentAboutRequest(
  unitId: number,
  unitName: string
) {
  const message =
    `У вас новый запрос на привязку к помещению ${unitName}. ` +
    "Чтобы принять или отклонить запрос, перейдите в «Мой профиль».";

  const sent = await notifyActiveResident(unitId, message);

  console.log("[UNIT NOTIFICATION] Результат уведомления о заявке:", {
    unitId,
    sent,
  });
}

// =====================================================
// УВЕДОМЛЕНИЕ ОБ ОТВЯЗКЕ ВТОРОГО ЖИЛЬЦА
// =====================================================

async function notifyActiveResidentAboutUnbinding(
  unitId: number,
  unitName: string
) {
  const message =
    `Второй жилец отменил свою привязку к помещению ${unitName}.`;

  const sent = await notifyActiveResident(unitId, message);

  console.log("[UNIT NOTIFICATION] Результат уведомления об отвязке:", {
    unitId,
    sent,
  });
}

// =====================================================
// НАЗВАНИЕ ПОМЕЩЕНИЯ
// =====================================================

function getUnitName(
  unitType: string,
  unitNumber: number,
  unitLetter = ""
) {
  const name = unitType === "flat" ? "Квартира" : "Апартаменты";

  return `${name} №${unitNumber}${unitLetter}`;
}

// =====================================================
// ПОЛУЧЕНИЕ TELEGRAM-ПОЛЬЗОВАТЕЛЯ
// =====================================================

async function getTelegramUser(initData: unknown) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken || typeof initData !== "string" || !initData) {
    return null;
  }

  validate(initData, botToken, { expiresIn: 3600 });

  const telegramData = parse(initData);
  const telegramUser = telegramData.user;

  if (!telegramUser?.id) {
    return null;
  }

  const isGroupMember = await checkTelegramGroupMembership(
    telegramUser.id
  );

  if (!isGroupMember) {
    throw new Error("GROUP_MEMBERSHIP_REQUIRED");
  }

  const { data: user, error } = await supabaseAdmin
    .from("telegram_users")
    .select("id, telegram_id, username, first_name, last_name")
    .eq("telegram_id", String(telegramUser.id))
    .single();

  if (error || !user) {
    return null;
  }

  return user;
}

// =====================================================
// ОШИБКА ДОСТУПА К ГРУППЕ
// =====================================================

function groupAccessErrorResponse(error: unknown) {
  if (
    error instanceof Error &&
    error.message === "GROUP_MEMBERSHIP_REQUIRED"
  ) {
    return NextResponse.json(
      {
        success: false,
        code: "GROUP_MEMBERSHIP_REQUIRED",
        error:
          "Доступ к приложению есть только у участников группы жильцов.",
      },
      { status: 403 }
    );
  }

  return null;
}

// =====================================================
// ЗАПИСЬ СОБЫТИЯ В ЖУРНАЛ
// =====================================================

async function writeUnitLog(params: {
  telegramUserId: number;
  unitId: number;
  action: string;
  details?: Record<string, unknown>;
}) {
  const { error } = await supabaseAdmin.from("logs").insert({
    actor_type: "resident",
    telegram_user_id: params.telegramUserId,
    unit_id: params.unitId,
    action: params.action,
    details: params.details ?? {},
  });

  if (error) {
    console.error("Ошибка записи события в журнал:", error);
    throw error;
  }
}

// =====================================================
// ИНФОРМАЦИЯ О TELEGRAM-ПОЛЬЗОВАТЕЛЕ
// =====================================================

function getTelegramUserInfo(user: {
  telegram_id: string;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
}) {
  const fullName = [user.first_name, user.last_name]
    .filter(Boolean)
    .join(" ");

  return [
    `👤 Пользователь: ${escapeHtml(fullName || "Не указано")}`,
    `🔹 Telegram ID: ${escapeHtml(user.telegram_id)}`,
    `🔹 Telegram: ${
      user.username
        ? `@${escapeHtml(user.username)}`
        : "не указан"
    }`,
  ].join("\n");
}

// =====================================================
// GET — ПРОВЕРКА ТЕКУЩЕЙ ПРИВЯЗКИ
// =====================================================

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const initData = searchParams.get("initData");

    const user = await getTelegramUser(initData);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить Telegram",
        },
        { status: 401 }
      );
    }

    const { data: membership, error } = await supabaseAdmin
      .from("unit_members")
      .select("id, unit_id, status")
      .eq("telegram_user_id", user.id)
      .in("status", ["active", "pending"])
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!membership) {
      return NextResponse.json({
        success: true,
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
      membership: {
        id: membership.id,
        status: membership.status,
        unitType: unit.unit_type,
        unitNumber: unit.unit_number,
        unitLetter: unit.unit_letter || "",
      },
    });
  } catch (error) {
    const accessError = groupAccessErrorResponse(error);

    if (accessError) {
      return accessError;
    }

    console.error("Ошибка проверки помещения:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить привязку помещения",
      },
      { status: 500 }
    );
  }
}

// =====================================================
// POST — СОЗДАНИЕ ПРИВЯЗКИ
// =====================================================

export async function POST(request: Request) {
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

    const user = await getTelegramUser(initData);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить Telegram",
        },
        { status: 401 }
      );
    }

    const { data: unit, error: unitError } = await supabaseAdmin
      .from("units")
      .select("id, unit_type, unit_number, unit_letter")
      .eq("unit_type", unitType)
      .eq("unit_number", number)
      .eq("unit_letter", unitLetter)
      .single();

    if (unitError || !unit) {
      return NextResponse.json(
        {
          success: false,
          error: "Помещение не найдено",
        },
        { status: 404 }
      );
    }

    const { data: existing, error: existingError } =
      await supabaseAdmin
        .from("unit_members")
        .select("id, status, unit_id")
        .eq("telegram_user_id", user.id)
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

    const { count: telegramCount, error: telegramCountError } =
      await supabaseAdmin
        .from("unit_members")
        .select("id", { count: "exact", head: true })
        .eq("unit_id", unit.id)
        .in("status", ["active", "pending"]);

    if (telegramCountError) {
      throw telegramCountError;
    }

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
          error:
            "К этому помещению уже привязаны два аккаунта",
        },
        { status: 409 }
      );
    }

    const status = totalCount === 0 ? "active" : "pending";

    const { error: insertError } = await supabaseAdmin
      .from("unit_members")
      .insert({
        unit_id: unit.id,
        telegram_user_id: user.id,
        status,
      });

    if (insertError) {
      console.error("Ошибка создания привязки:", insertError);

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

    await writeUnitLog({
      telegramUserId: user.id,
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
      },
    });

    const unitName = getUnitName(
      unit.unit_type,
      unit.unit_number,
      unit.unit_letter
    );

    // Уведомляем первого жильца, если создана заявка.
    if (status === "pending") {
      await notifyActiveResidentAboutRequest(
        unit.id,
        unitName
      );
    }

    const notification = [
      status === "active"
        ? "🔗 <b>НОВАЯ ПРИВЯЗКА ПОМЕЩЕНИЯ ЧЕРЕЗ TELEGRAM</b>"
        : "📩 <b>НОВАЯ ЗАЯВКА НА ПРИВЯЗКУ ЧЕРЕЗ TELEGRAM</b>",
      "",
      getTelegramUserInfo(user),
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
    const accessError = groupAccessErrorResponse(error);

    if (accessError) {
      return accessError;
    }

    console.error("Ошибка привязки помещения:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось проверить данные Telegram",
      },
      { status: 500 }
    );
  }
}

// =====================================================
// DELETE — ОТВЯЗКА ТЕКУЩЕГО TELEGRAM-АККАУНТА
// =====================================================

export async function DELETE(request: Request) {
  try {
    const body = await request.json();
    const user = await getTelegramUser(body?.initData);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить Telegram",
        },
        { status: 401 }
      );
    }

    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("unit_members")
        .select("id, unit_id, status")
        .eq("telegram_user_id", user.id)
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

    const { data: deleted, error: deleteError } =
      await supabaseAdmin
        .from("unit_members")
        .delete()
        .eq("id", membership.id)
        .eq("telegram_user_id", user.id)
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

    await writeUnitLog({
      telegramUserId: user.id,
      unitId: membership.unit_id,
      action: "unit_unbound",
      details: {
        unitType: unit.unit_type,
        unitNumber: unit.unit_number,
        unitLetter: unit.unit_letter || "",
        previousStatus: membership.status,
      },
    });

    const unitName = getUnitName(
      unit.unit_type,
      unit.unit_number,
      unit.unit_letter
    );

    // Если отвязался второй жилец, уведомляем первого.
    // Первый жилец может быть зарегистрирован в MAX или Telegram.
    if (membership.status === "pending") {
      await notifyActiveResidentAboutUnbinding(
        membership.unit_id,
        unitName
      );
    }

    const notification = [
      "🔓 <b>ОТВЯЗКА ПОМЕЩЕНИЯ ЧЕРЕЗ TELEGRAM</b>",
      "",
      getTelegramUserInfo(user),
      `🏠 Помещение: ${unitName}`,
      `📌 Предыдущий статус: ${
        membership.status === "active"
          ? "подтверждённая привязка"
          : "ожидающая заявка"
      }`,
      "",
      "Пользователь отвязал свой Telegram-аккаунт от помещения.",
    ].join("\n");

    await sendAdminNotification(notification);

    return NextResponse.json({
      success: true,
      message: "Ваш аккаунт отвязан от помещения",
    });
  } catch (error) {
    const accessError = groupAccessErrorResponse(error);

    if (accessError) {
      return accessError;
    }

    console.error("Ошибка отвязки помещения:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось отвязать помещение",
      },
      { status: 500 }
    );
  }
}
