import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

import * as tls from "node:tls";
import * as https from "node:https";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, isAbsolute } from "node:path";

export const runtime = "nodejs";

const NOTIFICATION_ADMIN_ID = "104613886";

const LETTERED_APARTMENTS = [10, 14, 22, 39, 43];
const APARTMENT_LETTER = "А";

// =====================================================
// ЗАГРУЗКА СЕРТИФИКАТОВ ДЛЯ MAX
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
// ДИАГНОСТИКА TLS
// =====================================================

function logMaxTlsDiagnostics() {
  const caSetting = process.env.NODE_EXTRA_CA_CERTS || "";

  const caResolved = caSetting
    ? isAbsolute(caSetting)
      ? caSetting
      : resolve(process.cwd(), caSetting)
    : resolve(
        process.cwd(),
        "./certs/russian_trusted_ca_bundle.crt"
      );

  const caExists = existsSync(caResolved);

  let caSize: number | null = null;
  let caError: string | null = null;

  if (caExists) {
    try {
      caSize = statSync(caResolved).size;
    } catch (error) {
      caError =
        error instanceof Error ? error.message : String(error);
    }
  }

  console.log("[MAX TLS STARTUP DIAGNOSTIC]", {
    nodeVersion: process.version,
    workingDirectory: process.cwd(),
    extraCaConfigured: Boolean(caSetting),
    extraCaPath: caResolved,
    caFileExists: caExists,
    caFileSizeBytes: caSize,
    caError,
  });
}

logMaxTlsDiagnostics();

// =====================================================
// ЗАЩИТА ТЕКСТА ДЛЯ TELEGRAM HTML
// =====================================================

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// =====================================================
// ОТПРАВКА УВЕДОМЛЕНИЯ АДМИНИСТРАТОРУ В TELEGRAM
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
      console.error("Не удалось отправить уведомление:", result);
    }
  } catch (error) {
    console.error("Ошибка отправки уведомления:", error);
  }
}

// =====================================================
// ФОРМИРОВАНИЕ ИМЕНИ ПОМЕЩЕНИЯ
// =====================================================

function getUnitName(
  unitType: string,
  unitNumber: number,
  unitLetter = ""
): string {
  const name =
    unitType === "flat" ? "Квартира" : "Апартаменты";

  return `${name} №${unitNumber}${unitLetter}`;
}

// =====================================================
// ОТПРАВКА ЛИЧНОГО СООБЩЕНИЯ ЖИЛЬЦУ В MAX
// ЧЕРЕЗ HTTPS С ДОПОЛНИТЕЛЬНЫМИ CA-СЕРТИФИКАТАМИ
// =====================================================

async function sendMaxResidentNotification(
  maxId: string | number,
  message: string
): Promise<boolean> {
  const botToken = process.env.MAX_BOT_TOKEN;

  if (!botToken) {
    console.error("[MAX] Не настроен MAX_BOT_TOKEN");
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
      console.error("[MAX] Сервер отклонил сообщение:", {
        maxId: String(maxId),
        status: responseData.statusCode,
        result,
      });

      return false;
    }

    console.log("[MAX] Уведомление успешно отправлено:", {
      maxId: String(maxId),
      status: responseData.statusCode,
    });

    return true;
  } catch (error) {
    const cause =
      error instanceof Error
        ? (error as Error & { cause?: unknown }).cause
        : undefined;

    console.error("[MAX] Ошибка отправки уведомления:", {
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
// ПОИСК ПЕРВОГО АКТИВНОГО ЖИЛЬЦА MAX
// =====================================================

async function getActiveMaxResident(
  unitId: number,
  excludedMaxUserId?: number
): Promise<string | null> {
  try {
    let query = supabaseAdmin
      .from("max_unit_members")
      .select("max_user_id")
      .eq("unit_id", unitId)
      .eq("status", "active");

    if (excludedMaxUserId !== undefined) {
      query = query.neq("max_user_id", excludedMaxUserId);
    }

    const { data: membership, error: membershipError } =
      await query.maybeSingle();

    if (membershipError) {
      console.error(
        "[MAX] Ошибка поиска активного жильца:",
        membershipError
      );

      return null;
    }

    if (!membership?.max_user_id) {
      console.log(
        "[MAX] Активный жилец MAX для помещения не найден:",
        unitId
      );

      return null;
    }

    const { data: maxUser, error: maxUserError } =
      await supabaseAdmin
        .from("max_users")
        .select("max_id")
        .eq("id", membership.max_user_id)
        .maybeSingle();

    if (maxUserError) {
      console.error(
        "[MAX] Ошибка получения MAX ID активного жильца:",
        maxUserError
      );

      return null;
    }

    if (!maxUser?.max_id) {
      console.error(
        "[MAX] У активного жильца отсутствует max_id:",
        membership.max_user_id
      );

      return null;
    }

    return String(maxUser.max_id);
  } catch (error) {
    console.error(
      "[MAX] Ошибка определения первого активного жильца:",
      error
    );

    return null;
  }
}

// =====================================================
// УВЕДОМЛЕНИЕ ПЕРВОГО ЖИЛЬЦА MAX О НОВОЙ ЗАЯВКЕ
// =====================================================

async function notifyActiveResidentAboutRequest(
  unitId: number,
  unitName: string
) {
  try {
    const maxId = await getActiveMaxResident(unitId);

    if (!maxId) {
      return;
    }

    const message =
      `У вас новый запрос на привязку к помещению ${unitName}. ` +
      "Чтобы принять или отклонить запрос, перейдите в «Мой профиль».";

    await sendMaxResidentNotification(maxId, message);
  } catch (error) {
    console.error(
      "[MAX] Ошибка уведомления о новой заявке:",
      error
    );
  }
}

// =====================================================
// УВЕДОМЛЕНИЕ ПЕРВОГО ЖИЛЬЦА MAX ОБ ОТВЯЗКЕ ВТОРОГО
// =====================================================

async function notifyActiveResidentAboutUnbinding(
  unitId: number,
  unitName: string,
  detachedUserId: number
) {
  try {
    const maxId = await getActiveMaxResident(
      unitId,
      detachedUserId
    );

    if (!maxId) {
      return;
    }

    const message =
      `Пользователь отменил свою привязку к помещению ${unitName}.`;

    await sendMaxResidentNotification(maxId, message);
  } catch (error) {
    console.error(
      "[MAX] Ошибка уведомления об отвязке второго жильца:",
      error
    );
  }
}

// =====================================================
// ФОРМИРОВАНИЕ ИНФОРМАЦИИ О ПОЛЬЗОВАТЕЛЕ MAX
// =====================================================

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
    `🔹 MAX: ${
      user.username
        ? `@${escapeHtml(user.username)}`
        : "не указан"
    }`,
  ].join("\n");
}

// =====================================================
// ПРОВЕРКА MAX-ПОЛЬЗОВАТЕЛЯ
// =====================================================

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

// =====================================================
// ЗАПИСЬ СОБЫТИЯ В ОБЩИЙ ЖУРНАЛ
// =====================================================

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

// =====================================================
// GET — ПРОВЕРКА ТЕКУЩЕЙ ПРИВЯЗКИ MAX
// =====================================================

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

// =====================================================
// POST — СОЗДАНИЕ ПРИВЯЗКИ MAX
// =====================================================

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
    const {
      count: telegramCount,
      error: telegramCountError,
    } = await supabaseAdmin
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

    // Уведомляем первого жильца MAX, только если создана
    // ожидающая заявка второго жильца.
    if (status === "pending") {
      await notifyActiveResidentAboutRequest(unit.id, unitName);
    }

    // Сохраняем существующее уведомление администратора в Telegram.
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

// =====================================================
// DELETE — ОТВЯЗКА ТЕКУЩЕГО MAX-АККАУНТА
// =====================================================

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
      const {
        count: maxPendingCount,
        error: maxPendingError,
      } = await supabaseAdmin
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

    const unitName = getUnitName(
      unit.unit_type,
      unit.unit_number,
      unit.unit_letter
    );

    // Если отвязался второй жилец, уведомляем первого активного
    // жильца MAX. Самого себя не уведомляем.
    if (membership.status === "pending") {
      await notifyActiveResidentAboutUnbinding(
        membership.unit_id,
        unitName,
        user.id
      );
    }

    // Сохраняем существующее уведомление администратора в Telegram.
    const notification = [
      "🔓 <b>ОТВЯЗКА ПОМЕЩЕНИЯ ЧЕРЕЗ MAX</b>",
      "",
      getMaxUserInfo(user),
      `🏠 Помещение: ${unitName}`,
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
