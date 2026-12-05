import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

async function checkAdmin(initData: string) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    throw new Error("Не настроен токен Telegram");
  }

  try {
    validate(initData, botToken, { expiresIn: 3600 });
  } catch (error) {
    console.error("Ошибка проверки Telegram initData:", error);
    return null;
  }

  const telegramData = parse(initData);
  const telegramId = telegramData.user?.id;

  if (!telegramId) {
    return null;
  }

  const { data: telegramUser, error: userError } = await supabaseAdmin
    .from("telegram_users")
    .select("id")
    .eq("telegram_id", telegramId)
    .maybeSingle();

  if (userError || !telegramUser) {
    console.error("Ошибка поиска пользователя Telegram:", userError);
    return null;
  }

  const { data: admin, error: adminError } = await supabaseAdmin
    .from("admins")
    .select("id, telegram_user_id")
    .eq("telegram_user_id", telegramUser.id)
    .maybeSingle();

  if (adminError || !admin) {
    console.error("Пользователь не найден среди администраторов:", adminError);
    return null;
  }

  return admin;
}

// Получение текущих настроек доступа
export async function GET(request: NextRequest) {
  try {
    const initData = request.headers.get("x-telegram-init-data");

    if (!initData) {
      return NextResponse.json(
        {
          success: false,
          error: "Не переданы данные Telegram",
        },
        { status: 401 }
      );
    }

    const admin = await checkAdmin(initData);

    if (!admin) {
      return NextResponse.json(
        {
          success: false,
          error: "Нет прав администратора или истекла авторизация Telegram",
        },
        { status: 403 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("gazebo_access_settings")
      .select("access_code, instruction, updated_at")
      .eq("id", 1)
      .single();

    if (error) {
      console.error("Ошибка загрузки настроек доступа:", error);
      throw error;
    }

    return NextResponse.json({
      success: true,
      settings: data,
    });
  } catch (error) {
    console.error("Ошибка GET access-settings:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось загрузить настройки доступа",
      },
      { status: 500 }
    );
  }
}

// Изменение кода и инструкции
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const { initData, accessCode, instruction } = body ?? {};

    if (
      typeof initData !== "string" ||
      !initData ||
      typeof accessCode !== "string" ||
      !/^\d{4}$/.test(accessCode) ||
      typeof instruction !== "string" ||
      instruction.length > 5000
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Укажите код из четырёх цифр и инструкцию не длиннее 5000 символов.",
        },
        { status: 400 }
      );
    }

    const admin = await checkAdmin(initData);

    if (!admin) {
      return NextResponse.json(
        {
          success: false,
          error: "Нет прав администратора или истекла авторизация Telegram",
        },
        { status: 403 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("gazebo_access_settings")
      .update({
        access_code: accessCode,
        instruction: instruction.trim(),
        updated_at: new Date().toISOString(),
        updated_by_telegram_user_id: admin.telegram_user_id,
      })
      .eq("id", 1)
      .select("access_code, instruction, updated_at")
      .single();

    if (error) {
      console.error("Ошибка сохранения настроек доступа:", error);
      throw error;
    }

    return NextResponse.json({
      success: true,
      message: "Настройки доступа сохранены",
      settings: data,
    });
  } catch (error) {
    console.error("Ошибка POST access-settings:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось сохранить настройки доступа",
      },
      { status: 500 }
    );
  }
}
