import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

import * as tls from "node:tls";
import * as https from "node:https";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, isAbsolute } from "node:path";

export const runtime = "nodejs";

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
// ОТПРАВКА УВЕДОМЛЕНИЯ ЖИЛЬЦУ MAX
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
// ПРОВЕРКА MAX-ПОЛЬЗОВАТЕЛЯ
// =====================================================

async function getCurrentUser(initData: unknown) {
  if (typeof initData !== "string" || !initData) {
    return null;
  }

  const maxUser = validateMaxInitData(initData);

  const { data: user, error } = await supabaseAdmin
    .from("max_users")
    .select("id, max_id")
    .eq("max_id", String(maxUser.id))
    .maybeSingle();

  if (error) {
    throw error;
  }

  return user;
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
// GET — ПОЛУЧЕНИЕ УЧАСТНИКОВ ПОМЕЩЕНИЯ
// =====================================================

export async function GET(request: NextRequest) {
  try {
    const initData = request.nextUrl.searchParams.get("initData");
    const currentUser = await getCurrentUser(initData);

    if (!currentUser) {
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
        .select("unit_id")
        .eq("max_user_id", currentUser.id)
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
        .eq("status", "active"),

      supabaseAdmin
        .from("max_unit_members")
        .select("id, max_user_id, created_at")
        .eq("unit_id", membership.unit_id)
        .eq("status", "active")
        .neq("max_user_id", currentUser.id),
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
    console.error("GET /api/max/unit/members error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось загрузить участников помещения",
      },
      { status: 500 }
    );
  }
}

// =====================================================
// DELETE — УДАЛЕНИЕ ВТОРОГО УЧАСТНИКА
// =====================================================

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();

    const currentUser = await getCurrentUser(body?.initData);
    const memberId = Number(body?.memberId);
    const memberPlatform = body?.memberPlatform;

    if (!currentUser) {
      return NextResponse.json(
        {
          success: false,
          error: "Не удалось проверить пользователя MAX",
        },
        { status: 401 }
      );
    }

    if (
      !Number.isInteger(memberId) ||
      memberId <= 0 ||
      !["telegram", "max"].includes(memberPlatform)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Некорректные данные участника",
        },
        { status: 400 }
      );
    }

    // Проверяем, что текущий пользователь является
    // первым активным жильцом MAX.
    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("max_unit_members")
        .select("unit_id")
        .eq("max_user_id", currentUser.id)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      throw membershipError;
    }

    if (!membership) {
      return NextResponse.json(
        {
          success: false,
          error: "Вы не привязаны к помещению",
        },
        { status: 403 }
      );
    }

    let removedFirstName = "Жилец";
    let removedTelegramUserId: number | null = null;
    let removedMaxUserId: number | null = null;

    // -------------------------------------------------
    // УДАЛЕНИЕ УЧАСТНИКА TELEGRAM
    // -------------------------------------------------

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
          {
            success: false,
            error: "Участник не найден или уже удалён",
          },
          { status: 404 }
        );
      }

      if (target.unit_id !== membership.unit_id) {
        return NextResponse.json(
          {
            success: false,
            error: "Этот участник не относится к вашему помещению",
          },
          { status: 403 }
        );
      }

      const { data: removedUser, error: userError } =
        await supabaseAdmin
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
            error: "Участник уже удалён или запись изменилась",
          },
          { status: 409 }
        );
      }
    } else {
      // -------------------------------------------------
      // УДАЛЕНИЕ УЧАСТНИКА MAX
      // -------------------------------------------------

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
          {
            success: false,
            error: "Участник не найден или уже удалён",
          },
          { status: 404 }
        );
      }

      if (target.max_user_id === currentUser.id) {
        return NextResponse.json(
          {
            success: false,
            error: "Нельзя удалить самого себя этим способом",
          },
          { status: 400 }
        );
      }

      if (target.unit_id !== membership.unit_id) {
        return NextResponse.json(
          {
            success: false,
            error: "Этот участник не относится к вашему помещению",
          },
          { status: 403 }
        );
      }

      const { data: removedUser, error: userError } =
        await supabaseAdmin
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
            error: "Участник уже удалён или запись изменилась",
          },
          { status: 409 }
        );
      }
    }

    // -------------------------------------------------
    // ЗАПИСЬ В ОБЩИЙ ЖУРНАЛ
    // -------------------------------------------------

    const { error: logError } = await supabaseAdmin
      .from("logs")
      .insert({
        actor_type: "resident",
        max_user_id: currentUser.id,
        unit_id: membership.unit_id,
        action: "unit_member_removed",
        details: {
          removedPlatform: memberPlatform,
          removedTelegramUserId,
          removedMaxUserId,
          removedFirstName,
          source: "max",
        },
      });

    if (logError) {
      console.error(
        "Ошибка записи удаления в журнал:",
        logError
      );
    }

    // -------------------------------------------------
    // УВЕДОМЛЕНИЕ ПЕРВОГО ЖИЛЬЦА MAX
    // -------------------------------------------------

    // Уведомляем только после успешного удаления второго
    // активного участника. Получателем является текущий
    // активный жилец MAX, который выполнил удаление.
    const { data: unit, error: unitError } =
      await supabaseAdmin
        .from("units")
        .select("unit_type, unit_number, unit_letter")
        .eq("id", membership.unit_id)
        .maybeSingle();

    if (unitError) {
      console.error(
        "[MAX] Не удалось получить название помещения для уведомления:",
        unitError
      );
    }

    const unitName = unit
      ? getUnitName(
          unit.unit_type,
          unit.unit_number,
          unit.unit_letter || ""
        )
      : "вашему помещению";

    const notification =
      `Пользователь ${removedFirstName} отвязан от помещения ${unitName}.`;

    await sendMaxResidentNotification(
      currentUser.max_id,
      notification
    );

    return NextResponse.json({
      success: true,
      message: "Участник удалён из помещения",
    });
  } catch (error) {
    console.error("DELETE /api/max/unit/members error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось удалить участника",
      },
      { status: 500 }
    );
  }
}
