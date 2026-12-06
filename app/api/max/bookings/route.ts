import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

import * as tls from "node:tls";
import * as https from "node:https";
import { X509Certificate } from "node:crypto";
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
    throw new Error(
      `CA-файл не найден: ${caResolved}`
    );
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

  // Сохраняем стандартные доверенные сертификаты Node.js
  // и добавляем сертификаты из нашего файла.
  maxHttpsAgent = new https.Agent({
    keepAlive: true,
    ca: [
      ...tls.rootCertificates,
      caBundle,
    ],
    rejectUnauthorized: true,
  });

  return maxHttpsAgent;
}

// =====================================================
// ДИАГНОСТИКА TLS ПРИ ЗАПУСКЕ NODE.JS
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
  let caSubjects: string[] = [];
  let caError: string | null = null;

  if (caExists) {
    try {
      caSize = statSync(caResolved).size;

      const caBundle = readFileSync(caResolved, "utf8");

      const certificates =
        caBundle.match(
          /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g
        ) || [];

      caSubjects = certificates.map((cert) => {
        try {
          return new X509Certificate(cert).subject;
        } catch {
          return "Не удалось прочитать сертификат";
        }
      });
    } catch (error) {
      caError =
        error instanceof Error
          ? error.message
          : String(error);
    }
  }

  console.log("[MAX TLS STARTUP DIAGNOSTIC]", {
    nodeVersion: process.version,
    workingDirectory: process.cwd(),
    extraCaConfigured: Boolean(caSetting),
    extraCaPath: caResolved,
    caFileExists: caExists,
    caFileSizeBytes: caSize,
    caCertificatesCount: caSubjects.length,
    caCertificateSubjects: caSubjects,
    caError,
  });
}

logMaxTlsDiagnostics();

// =====================================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// =====================================================

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatTime(value: string): string {
  return value.slice(0, 5);
}

// =====================================================
// TELEGRAM
// =====================================================

async function sendTelegramMessage(
  chatId: string | number,
  message: string
): Promise<boolean> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    console.error("Не настроен TELEGRAM_BOT_TOKEN");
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
          chat_id: chatId,
          text: message,
          parse_mode: "HTML",
        }),
      }
    );

    const result = await response.json();

    if (!response.ok || !result.ok) {
      console.error(
        "Не удалось отправить сообщение Telegram:",
        result
      );
      return false;
    }

    return true;
  } catch (error) {
    console.error(
      "Ошибка отправки сообщения Telegram:",
      error
    );
    return false;
  }
}

// =====================================================
// ПОЛУЧЕНИЕ TELEGRAM ID АДМИНИСТРАТОРОВ
// =====================================================

async function getAllAdminTelegramIds(): Promise<string[]> {
  try {
    const { data: admins, error: adminsError } =
      await supabaseAdmin
        .from("admins")
        .select("telegram_user_id");

    if (adminsError) {
      console.error(
        "Ошибка загрузки списка администраторов:",
        adminsError
      );
      return [];
    }

    const telegramUserIds = [
      ...new Set(
        (admins ?? [])
          .map((admin) => admin.telegram_user_id)
          .filter(
            (id): id is number =>
              typeof id === "number"
          )
      ),
    ];

    if (telegramUserIds.length === 0) {
      return [];
    }

    const { data: telegramUsers, error: usersError } =
      await supabaseAdmin
        .from("telegram_users")
        .select("id, telegram_id")
        .in("id", telegramUserIds);

    if (usersError) {
      console.error(
        "Ошибка загрузки Telegram ID администраторов:",
        usersError
      );
      return [];
    }

    return [
      ...new Set(
        (telegramUsers ?? [])
          .map((user) => String(user.telegram_id))
          .filter((id) => id.length > 0)
      ),
    ];
  } catch (error) {
    console.error(
      "Ошибка получения администраторов:",
      error
    );
    return [];
  }
}

// =====================================================
// УВЕДОМЛЕНИЯ АДМИНИСТРАТОРОВ
// =====================================================

async function sendAdminNotifications(message: string) {
  const adminTelegramIds =
    await getAllAdminTelegramIds();

  if (adminTelegramIds.length === 0) {
    console.error(
      "Не найдены Telegram ID администраторов"
    );
    return;
  }

  const results = await Promise.allSettled(
    adminTelegramIds.map((telegramId) =>
      sendTelegramMessage(telegramId, message)
    )
  );

  results.forEach((result, index) => {
    if (
      result.status === "rejected" ||
      (result.status === "fulfilled" && !result.value)
    ) {
      console.error(
        `Не удалось уведомить администратора ${adminTelegramIds[index]}`
      );
    }
  });
}

// =====================================================
// ОТПРАВКА СООБЩЕНИЯ MAX ЧЕРЕЗ HTTPS
// =====================================================

async function sendMaxMessage(
  maxUserId: string,
  message: string
): Promise<boolean> {
  const botToken = process.env.MAX_BOT_TOKEN;

  if (!botToken) {
    console.error("Не настроен MAX_BOT_TOKEN");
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
          path: `/messages?user_id=${encodeURIComponent(maxUserId)}`,
          method: "POST",
          agent,
          headers: {
            Authorization: botToken,
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(
              requestBody
            ),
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
      console.error(
        "Не удалось отправить сообщение MAX:",
        {
          status: responseData.statusCode,
          result,
        }
      );

      return false;
    }

    console.log(
      "[MAX HTTPS] Сообщение успешно отправлено:",
      {
        maxUserId,
        status: responseData.statusCode,
      }
    );

    return true;
  } catch (error) {
    const cause =
      error instanceof Error
        ? (error as Error & { cause?: unknown }).cause
        : undefined;

    console.error("Ошибка отправки сообщения MAX:", {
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
// ОТПРАВКА ИНФОРМАЦИИ О ДОСТУПЕ ЖИЛЬЦУ MAX
// =====================================================

async function sendAccessInformation(
  maxUserId: string,
  bookingDate: string,
  startTime: string,
  endTime: string,
  gazeboNumber: number
) {
  try {
    const { data: settings, error } =
      await supabaseAdmin
        .from("gazebo_access_settings")
        .select("access_code, instruction")
        .eq("id", 1)
        .single();

    if (error || !settings) {
      console.error(
        "Не удалось загрузить настройки доступа:",
        error
      );
      return;
    }

    if (!settings.access_code) {
      console.error(
        "Код доступа не настроен. Сообщение жильцу MAX не отправлено."
      );
      return;
    }

    const [year, month, day] =
      bookingDate.split("-");

    const formattedDate =
      `${day}.${month}.${year.slice(-2)}`;

    const formattedStartTime =
      startTime.replace(":", ".");

    const formattedEndTime =
      endTime.replace(":", ".");

    const instruction =
      settings.instruction?.trim();

    const message = [
      "✅ ВАШЕ БРОНИРОВАНИЕ ПОДТВЕРЖДЕНО!",
      "",
      `🌿 Беседка №${gazeboNumber}`,
      `📅 Дата: ${formattedDate}`,
      `🕒 Время: ${formattedStartTime}–${formattedEndTime}`,
      "",
      "🔐 КОД ДОСТУПА:",
      settings.access_code,
      "",
      instruction
        ? `ИНСТРУКЦИЯ ДЛЯ ЖИЛЬЦОВ:\n${instruction}`
        : "",
      "",
      "Желаем приятного отдыха! 🌿",
    ]
      .filter((line) => line !== "")
      .join("\n");

    await sendMaxMessage(maxUserId, message);
  } catch (error) {
    console.error(
      "Ошибка отправки информации о доступе жильцу MAX:",
      error
    );
  }
}

// =====================================================
// СОЗДАНИЕ БРОНИРОВАНИЯ MAX
// =====================================================

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const {
      initData,
      unitId,
      date,
      time,
      duration,
      gazeboNumber,
      untilEndOfDay,
    } = body ?? {};

    if (!initData || typeof initData !== "string") {
      return NextResponse.json(
        {
          success: false,
          error: "Отсутствуют данные авторизации MAX.",
        },
        { status: 400 }
      );
    }

    if (typeof untilEndOfDay !== "boolean") {
      return NextResponse.json(
        {
          success: false,
          error: "Не указан режим продолжительности бронирования.",
        },
        { status: 400 }
      );
    }

    const parsedUnitId = Number(unitId);
    const parsedDuration = Number(duration);
    const parsedGazeboNumber = Number(gazeboNumber);

    if (
      !Number.isSafeInteger(parsedUnitId) ||
      parsedUnitId <= 0 ||
      typeof date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof time !== "string" ||
      !/^\d{2}:\d{2}$/.test(time) ||
      !Number.isInteger(parsedDuration) ||
      ![1, 2].includes(parsedGazeboNumber)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Некорректные данные бронирования.",
        },
        { status: 400 }
      );
    }

    const [startHour, startMinute] =
      time.split(":").map(Number);

    const allowedStartHours = [
      10, 12, 14, 16, 18, 20,
    ];

    if (
      !Number.isInteger(startHour) ||
      !Number.isInteger(startMinute) ||
      !allowedStartHours.includes(startHour) ||
      startMinute !== 0
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Время начала должно быть одним из доступных: 10:00, 12:00, 14:00, 16:00, 18:00 или 20:00.",
        },
        { status: 400 }
      );
    }

    let actualDuration: number;
    let calculatedEndTime: string;

    if (untilEndOfDay) {
      actualDuration = 23 - startHour;

      if (actualDuration < 2) {
        return NextResponse.json(
          {
            success: false,
            error:
              "До конца дня должно оставаться не менее 2 часов.",
          },
          { status: 400 }
        );
      }

      if (parsedDuration !== actualDuration) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Некорректная продолжительность бронирования до конца дня.",
          },
          { status: 400 }
        );
      }

      calculatedEndTime = "23:00";
    } else {
      if (![2, 4, 6].includes(parsedDuration)) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Длительность должна составлять 2, 4 или 6 часов.",
          },
          { status: 400 }
        );
      }

      actualDuration = parsedDuration;

      const endHour = startHour + actualDuration;

      if (endHour > 23) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Бронь должна завершаться не позже 23:00.",
          },
          { status: 400 }
        );
      }

      calculatedEndTime =
        `${String(endHour).padStart(2, "0")}:00`;
    }

    // Проверяем подлинность данных MAX
    const maxUser = validateMaxInitData(initData);

    // Находим пользователя MAX в базе
    const { data: user, error: userError } =
      await supabaseAdmin
        .from("max_users")
        .select(
          "id, max_id, username, first_name, last_name"
        )
        .eq("max_id", String(maxUser.id))
        .maybeSingle();

    if (userError) {
      console.error(
        "Ошибка поиска пользователя MAX:",
        userError
      );

      return NextResponse.json(
        {
          success: false,
          error:
            "Не удалось получить данные пользователя MAX.",
        },
        { status: 500 }
      );
    }

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Пользователь MAX не найден. Откройте профиль и повторите авторизацию.",
        },
        { status: 404 }
      );
    }

    // Проверяем активную привязку пользователя к помещению
    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("max_unit_members")
        .select("id")
        .eq("max_user_id", user.id)
        .eq("unit_id", parsedUnitId)
        .eq("status", "active")
        .maybeSingle();

    if (membershipError) {
      console.error(
        "Ошибка проверки привязки MAX:",
        membershipError
      );

      return NextResponse.json(
        {
          success: false,
          error:
            "Не удалось проверить привязку к помещению.",
        },
        { status: 500 }
      );
    }

    if (!membership) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Вы не привязаны к этому помещению или ваша заявка ещё не подтверждена.",
        },
        { status: 403 }
      );
    }

    // Получаем информацию о помещении
    const { data: unit, error: unitError } =
      await supabaseAdmin
        .from("units")
        .select("unit_type, unit_number, unit_letter")
        .eq("id", parsedUnitId)
        .single();

    if (unitError || !unit) {
      console.error(
        "Ошибка получения помещения:",
        unitError
      );

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось определить помещение.",
        },
        { status: 500 }
      );
    }

    // Создаём бронирование через SQL-функцию
    const { data, error: bookingError } =
      await supabaseAdmin.rpc(
        "create_gazebo_booking_max_v2",
        {
          p_max_user_id: user.id,
          p_unit_id: parsedUnitId,
          p_booking_date: date,
          p_start_time: time,
          p_duration_hours: actualDuration,
          p_gazebo_number: parsedGazeboNumber,
          p_until_end_of_day: untilEndOfDay,
        }
      );

    if (bookingError) {
      console.error(
        "Ошибка создания MAX-бронирования:",
        bookingError
      );

      return NextResponse.json(
        {
          success: false,
          error:
            bookingError.message ||
            "Не удалось создать бронирование.",
        },
        { status: 400 }
      );
    }

    // Обрабатываем результат SQL-функции
    const bookingResult =
      typeof data === "string"
        ? JSON.parse(data)
        : data;

    const endTime = bookingResult?.end_time
      ? formatTime(bookingResult.end_time)
      : calculatedEndTime;

    // Записываем создание бронирования в общий журнал
    const { error: logError } = await supabaseAdmin
      .from("logs")
      .insert({
        actor_type: "resident",
        max_user_id: user.id,
        unit_id: parsedUnitId,
        action: "booking_created",
        booking_id: bookingResult?.booking_id ?? null,
        gazebo_number: parsedGazeboNumber,
        booking_date: date,
        start_time: time,
        end_time: endTime,
        details: {
          source: "max",
          platform: "max",
          duration_hours: actualDuration,
          until_end_of_day: untilEndOfDay,
        },
      });

    if (logError) {
      console.error(
        "Ошибка записи MAX-бронирования в журнал:",
        logError
      );
    }

    // Формируем данные помещения и пользователя
    const unitName =
      unit.unit_type === "flat"
        ? "Квартира"
        : "Апартаменты";

    const unitLabel =
      `${unitName} №${unit.unit_number}${unit.unit_letter || ""}`;

    const firstName = user.first_name || "Не указано";
    const lastName = user.last_name || "";

    const username = user.username
      ? `@${user.username}`
      : "не указан";

    // Подготавливаем уведомление администраторам
    const adminMessage = [
      "📅 <b>НОВОЕ БРОНИРОВАНИЕ ЧЕРЕЗ MAX!</b>",
      "",
      `👤 Пользователь: ${escapeHtml(
        `${firstName} ${lastName}`.trim()
      )}`,
      `🔹 MAX: ${escapeHtml(username)}`,
      `🏠 Помещение: ${escapeHtml(unitLabel)}`,
      `🌿 Беседка №${parsedGazeboNumber}`,
      `📆 Дата: ${date}`,
      `🕒 Время: ${time}–${endTime}`,
      `⏱ Продолжительность: ${actualDuration} ч.`,
      untilEndOfDay
        ? "🌙 Режим: До конца дня"
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    // Уведомления отправляются независимо от создания брони
    await Promise.allSettled([
      sendAccessInformation(
        String(user.max_id),
        date,
        time,
        endTime,
        parsedGazeboNumber
      ),
      sendAdminNotifications(adminMessage),
    ]);

    return NextResponse.json({
      success: true,
      result: data,
    });
  } catch (error) {
    console.error(
      "Ошибка POST /api/max/bookings:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          "Не удалось проверить запрос на бронирование MAX.",
      },
      { status: 401 }
    );
  }
}
