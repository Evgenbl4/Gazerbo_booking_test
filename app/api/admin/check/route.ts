import { NextRequest, NextResponse } from "next/server";
import { parse, validate } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const initData = body.initData;
    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken) {
      return NextResponse.json(
        { success: false, error: "Не настроен Telegram Bot Token." },
        { status: 500 }
      );
    }

    if (!initData) {
      return NextResponse.json(
        { success: false, error: "Не получены данные Telegram." },
        { status: 400 }
      );
    }

    validate(initData, botToken, { expiresIn: 3600 });

    const telegramData = parse(initData);

    if (!telegramData.user) {
      return NextResponse.json(
        { success: false, error: "Не удалось определить пользователя Telegram." },
        { status: 401 }
      );
    }

    const telegramId = String(telegramData.user.id);

    const { data: telegramUser, error: userError } = await supabaseAdmin
      .from("telegram_users")
      .select("id")
      .eq("telegram_id", telegramId)
      .maybeSingle();

    if (userError || !telegramUser) {
      return NextResponse.json(
        { success: false, error: "Пользователь не найден." },
        { status: 404 }
      );
    }

    const { data: admin, error: adminError } = await supabaseAdmin
      .from("admins")
      .select("id")
      .eq("telegram_user_id", telegramUser.id)
      .maybeSingle();

    if (adminError) {
      console.error("Ошибка проверки администратора:", adminError);
      return NextResponse.json(
        { success: false, error: "Не удалось проверить права администратора." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      isAdmin: Boolean(admin),
    });
  } catch (error) {
    console.error("Ошибка проверки администратора:", error);
    return NextResponse.json(
      { success: false, error: "Не удалось проверить данные Telegram." },
      { status: 401 }
    );
  }
}