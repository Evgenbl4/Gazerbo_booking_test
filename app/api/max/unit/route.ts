import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase";
import { validateMaxInitData } from "@/app/lib/max-auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const initData = request.nextUrl.searchParams.get("initData");

    if (!initData) {
      return NextResponse.json(
        { success: false, error: "Отсутствуют данные авторизации MAX" },
        { status: 400 }
      );
    }

    // Проверяем подлинность данных MAX
    const maxUser = validateMaxInitData(initData);

    // Находим пользователя в базе
    const { data: user, error: userError } = await supabaseAdmin
      .from("max_users")
      .select("id, max_id, first_name, last_name, username")
      .eq("max_id", String(maxUser.id))
      .maybeSingle();

    if (userError) {
      console.error("MAX user lookup error:", userError);

      return NextResponse.json(
        { success: false, error: "Не удалось найти пользователя MAX" },
        { status: 500 }
      );
    }

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Пользователь MAX не зарегистрирован" },
        { status: 404 }
      );
    }

    // Ищем активную привязку или ожидающую подтверждения заявку
    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("max_unit_members")
        .select(`
          id,
          status,
          unit_id,
          created_at,
          units (
            unit_type,
            unit_number
          )
        `)
        .eq("max_user_id", user.id)
        .in("status", ["active", "pending"])
        .maybeSingle();

    if (membershipError) {
      console.error("MAX membership lookup error:", membershipError);

      return NextResponse.json(
        { success: false, error: "Не удалось получить привязку помещения" },
        { status: 500 }
      );
    }

    if (!membership) {
      return NextResponse.json({
        success: true,
        user,
        membership: null,
      });
    }

    const unit = Array.isArray(membership.units)
      ? membership.units[0]
      : membership.units;

    return NextResponse.json({
      success: true,
      user,
      membership: {
        id: membership.id,
        status: membership.status,
        unitId: membership.unit_id,
        unitType: unit?.unit_type ?? null,
        unitNumber: unit?.unit_number ?? null,
        createdAt: membership.created_at,
      },
    });
  } catch (error) {
    console.error("MAX unit lookup error:", error);

    return NextResponse.json(
      { success: false, error: "Не удалось проверить привязку MAX" },
      { status: 401 }
    );
  }
}
