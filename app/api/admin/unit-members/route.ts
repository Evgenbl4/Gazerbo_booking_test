import { NextRequest, NextResponse } from "next/server";
import { validate, parse } from "@tma.js/init-data-node";
import { supabaseAdmin } from "@/app/lib/supabase";

async function checkAdmin(initData: string) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    throw new Error("Не настроен токен Telegram");
  }

  validate(initData, botToken, { expiresIn: 3600 });

  const telegramData = parse(initData);
  const telegramId = telegramData.user?.id;

  if (!telegramId) return null;

  const { data: telegramUser, error: userError } = await supabaseAdmin
    .from("telegram_users")
    .select("id")
    .eq("telegram_id", telegramId)
    .maybeSingle();

  if (userError) throw userError;
  if (!telegramUser) return null;

  const { data: admin, error: adminError } = await supabaseAdmin
    .from("admins")
    .select("id")
    .eq("telegram_user_id", telegramUser.id)
    .maybeSingle();

  if (adminError) throw adminError;
  if (!admin) return null;

  return {
    id: admin.id,
    telegramUserId: telegramUser.id,
  };
}

function displayName(
  user: {
    first_name?: string | null;
    last_name?: string | null;
    username?: string | null;
  } | null
) {
  if (!user) return "Имя не указано";

  const name = [user.first_name, user.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  if (name) return name;
  if (user.username) return `@${user.username}`;

  return "Имя не указано";
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { initData, action } = body;

    if (!initData) {
      return NextResponse.json(
        { success: false, error: "Не переданы данные Telegram" },
        { status: 401 }
      );
    }

    const admin = await checkAdmin(initData);

    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Нет прав администратора" },
        { status: 403 }
      );
    }

    // Отвязка конкретного аккаунта от помещения
    if (action === "unbind") {
      const { platform, membershipId } = body;
      const parsedMembershipId = Number(membershipId);

      if (
        !["telegram", "max"].includes(platform) ||
        !Number.isSafeInteger(parsedMembershipId) ||
        parsedMembershipId <= 0
      ) {
        return NextResponse.json(
          {
            success: false,
            error: "Некорректные данные отвязки",
          },
          { status: 400 }
        );
      }

      let unitId: number;
      let previousStatus: string;
      let memberUserId: number;

      // Получаем привязку Telegram
      if (platform === "telegram") {
        const { data: membership, error } = await supabaseAdmin
          .from("unit_members")
          .select("id, unit_id, status, telegram_user_id")
          .eq("id", parsedMembershipId)
          .maybeSingle();

        if (error) throw error;

        if (!membership) {
          return NextResponse.json(
            {
              success: false,
              error: "Привязка уже удалена или не найдена",
            },
            { status: 404 }
          );
        }

        unitId = membership.unit_id;
        previousStatus = membership.status;
        memberUserId = membership.telegram_user_id;
      } else {
        // Получаем привязку MAX
        const { data: membership, error } = await supabaseAdmin
          .from("max_unit_members")
          .select("id, unit_id, status, max_user_id")
          .eq("id", parsedMembershipId)
          .maybeSingle();

        if (error) throw error;

        if (!membership) {
          return NextResponse.json(
            {
              success: false,
              error: "Привязка уже удалена или не найдена",
            },
            { status: 404 }
          );
        }

        unitId = membership.unit_id;
        previousStatus = membership.status;
        memberUserId = membership.max_user_id;
      }

      // Получаем данные пользователя
      let member: {
        first_name: string | null;
        last_name: string | null;
        username: string | null;
      } | null = null;

      if (platform === "telegram") {
        const { data, error } = await supabaseAdmin
          .from("telegram_users")
          .select("first_name, last_name, username")
          .eq("id", memberUserId)
          .maybeSingle();

        if (error) throw error;

        member = data;
      } else {
        const { data, error } = await supabaseAdmin
          .from("max_users")
          .select("first_name, last_name, username")
          .eq("id", memberUserId)
          .maybeSingle();

        if (error) throw error;

        member = data;
      }

      const removedName = displayName(member);

      // Удаляем только выбранную привязку
      if (platform === "telegram") {
        const { error } = await supabaseAdmin
          .from("unit_members")
          .delete()
          .eq("id", parsedMembershipId);

        if (error) throw error;
      } else {
        const { error } = await supabaseAdmin
          .from("max_unit_members")
          .delete()
          .eq("id", parsedMembershipId);

        if (error) throw error;
      }

      // Записываем действие администратора в журнал
      const { error: logError } = await supabaseAdmin
        .from("logs")
        .insert({
          actor_type: "admin",
          telegram_user_id: admin.telegramUserId,
          unit_id: unitId,
          action: "unit_unbound",
          details: {
            adminAction: true,
            platform,
            source: platform,
            membershipId: parsedMembershipId,
            removedUserName: removedName,
            removedFirstName: member?.first_name ?? null,
            removedLastName: member?.last_name ?? null,
            previousStatus,
          },
        });

      if (logError) {
        console.error(
          "Ошибка записи журнала отвязки:",
          logError
        );

        throw logError;
      }

      return NextResponse.json({
        success: true,
        message: "Аккаунт успешно отвязан от помещения",
      });
    }

    // Загружаем все привязки Telegram и MAX
    const [
      telegramMembershipsResult,
      maxMembershipsResult,
    ] = await Promise.all([
      supabaseAdmin
        .from("unit_members")
        .select("id, unit_id, status, telegram_user_id"),

      supabaseAdmin
        .from("max_unit_members")
        .select("id, unit_id, status, max_user_id, created_at"),
    ]);

    if (telegramMembershipsResult.error) {
      throw telegramMembershipsResult.error;
    }

    if (maxMembershipsResult.error) {
      throw maxMembershipsResult.error;
    }

    const telegramMemberships =
      telegramMembershipsResult.data ?? [];

    const maxMemberships =
      maxMembershipsResult.data ?? [];

    // Собираем ID пользователей
    const telegramUserIds = [
      ...new Set(
        telegramMemberships.map(
          (item) => item.telegram_user_id
        )
      ),
    ];

    const maxUserIds = [
      ...new Set(
        maxMemberships.map(
          (item) => item.max_user_id
        )
      ),
    ];

    // Собираем ID помещений
    const unitIds = [
      ...new Set([
        ...telegramMemberships.map(
          (item) => item.unit_id
        ),
        ...maxMemberships.map(
          (item) => item.unit_id
        ),
      ]),
    ];

    // Загружаем пользователей и помещения
    const [
      telegramUsersResult,
      maxUsersResult,
      unitsResult,
    ] = await Promise.all([
      telegramUserIds.length > 0
        ? supabaseAdmin
            .from("telegram_users")
            .select(
              "id, telegram_id, username, first_name, last_name"
            )
            .in("id", telegramUserIds)
        : Promise.resolve({
            data: [],
            error: null,
          }),

      maxUserIds.length > 0
        ? supabaseAdmin
            .from("max_users")
            .select(
              "id, max_id, username, first_name, last_name"
            )
            .in("id", maxUserIds)
        : Promise.resolve({
            data: [],
            error: null,
          }),

      unitIds.length > 0
        ? supabaseAdmin
            .from("units")
            .select(
              "id, unit_type, unit_number, unit_letter"
            )
            .in("id", unitIds)
        : Promise.resolve({
            data: [],
            error: null,
          }),
    ]);

    if (telegramUsersResult.error) {
      throw telegramUsersResult.error;
    }

    if (maxUsersResult.error) {
      throw maxUsersResult.error;
    }

    if (unitsResult.error) {
      throw unitsResult.error;
    }

    const telegramUsers = telegramUsersResult.data ?? [];
    const maxUsers = maxUsersResult.data ?? [];
    const units = unitsResult.data ?? [];

    // Формируем единый список привязанных аккаунтов
    const members = [
      ...telegramMemberships.map((membership) => {
        const user =
          telegramUsers.find(
            (item) =>
              item.id === membership.telegram_user_id
          ) ?? null;

        return {
          id: membership.id,
          unit_id: membership.unit_id,
          platform: "telegram",
          status: membership.status,
          created_at: null,
          user_name: displayName(user),
          username: user?.username ?? null,
        };
      }),

      ...maxMemberships.map((membership) => {
        const user =
          maxUsers.find(
            (item) =>
              item.id === membership.max_user_id
          ) ?? null;

        return {
          id: membership.id,
          unit_id: membership.unit_id,
          platform: "max",
          status: membership.status,
          created_at: membership.created_at ?? null,
          user_name: displayName(user),
          username: user?.username ?? null,
        };
      }),
    ];

    // Оставляем только помещения, к которым есть привязки
    const boundUnitIds = [
      ...new Set(
        members.map((item) => item.unit_id)
      ),
    ];

    const boundUnits = units
      .filter((unit) => boundUnitIds.includes(unit.id))
      .map((unit) => ({
        ...unit,
        members: members.filter(
          (member) => member.unit_id === unit.id
        ),
      }))
      .sort((a, b) => {
        if (a.unit_type !== b.unit_type) {
          return a.unit_type === "flat" ? -1 : 1;
        }

        if (a.unit_number !== b.unit_number) {
          return a.unit_number - b.unit_number;
        }

        return (a.unit_letter ?? "").localeCompare(
          b.unit_letter ?? ""
        );
      });

    return NextResponse.json({
      success: true,
      units: boundUnits,
    });
  } catch (error) {
    console.error(
      "Ошибка POST /api/admin/unit-members:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          "Не удалось выполнить операцию с привязками помещений",
      },
      { status: 500 }
    );
  }
}
