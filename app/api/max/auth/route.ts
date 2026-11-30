import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const initData = body?.initData;

    if (!initData || typeof initData !== "string") {
      return NextResponse.json(
        { error: "Отсутствуют данные авторизации MAX" },
        { status: 400 }
      );
    }

    // Проверяем подлинность данных MAX
    const maxUser = validateMaxInitData(initData);

    // Сохраняем или обновляем пользователя MAX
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
      console.error("MAX user database error:", error);

      return NextResponse.json(
        { error: "Не удалось сохранить пользователя MAX" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      user,
    });
  } catch (error) {
    console.error("MAX authentication error:", error);

    return NextResponse.json(
      { error: "Не удалось авторизовать пользователя MAX" },
      { status: 401 }
    );
  }
}
