import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let stage = "reading_request";

  try {
    const body = await request.json();
    const initData = body?.initData;

    if (!initData || typeof initData !== "string") {
      console.error("MAX auth: отсутствуют данные initData");

      return NextResponse.json(
        {
          success: false,
          error: "Отсутствуют данные авторизации MAX",
          code: "MAX_INIT_DATA_MISSING",
        },
        { status: 400 }
      );
    }

    stage = "validating_init_data";

    // Проверяем подлинность данных запуска MAX.
    // Сам initData нигде не записываем.
    const maxUser = validateMaxInitData(initData);

    stage = "saving_user";

    // Сохраняем или обновляем пользователя MAX.
    const { data: user, error } = await supabaseAdmin
      .from("max_users")
      .upsert(
        {
          max_id: String(maxUser.id),
          username: maxUser.username ?? null,
          first_name: maxUser.first_name ?? null,
          last_name: maxUser.last_name ?? null,
        },
        {
          onConflict: "max_id",
        }
      )
      .select("id, max_id, username, first_name, last_name")
      .single();

    if (error) {
      console.error("MAX auth: ошибка сохранения пользователя в Supabase", {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });

      return NextResponse.json(
        {
          success: false,
          error: "Не удалось сохранить пользователя MAX",
          code: "MAX_DATABASE_ERROR",
        },
        { status: 500 }
      );
    }

    console.log("MAX auth: пользователь успешно авторизован", {
      maxUserId: user.id,
    });

    return NextResponse.json({
      success: true,
      user,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Неизвестная ошибка";

    console.error("MAX auth: ошибка авторизации", {
      stage,
      message,
    });

    return NextResponse.json(
      {
        success: false,
        error: "Не удалось авторизовать пользователя MAX",
        code:
          stage === "validating_init_data"
            ? "MAX_VALIDATION_ERROR"
            : "MAX_AUTH_ERROR",
      },
      { status: 401 }
    );
  }
}
