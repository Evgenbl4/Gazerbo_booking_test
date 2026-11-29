import { NextResponse } from 'next/server'
import { validate, parse } from '@tma.js/init-data-node'
import { supabaseAdmin } from '@/app/lib/supabase'

export const runtime = 'nodejs'

async function getTelegramUser(initData: unknown) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN

  if (!botToken || typeof initData !== 'string' || !initData) {
    return null
  }

  validate(initData, botToken, { expiresIn: 3600 })

  const telegramData = parse(initData)

  if (!telegramData.user?.id) {
    return null
  }

  const { data: user, error } = await supabaseAdmin
    .from('telegram_users')
    .select('id')
    .eq('telegram_id', telegramData.user.id)
    .single()

  if (error || !user) {
    return null
  }

  return user
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const initData = searchParams.get('initData')

    const user = await getTelegramUser(initData)

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Не удалось проверить Telegram' },
        { status: 401 }
      )
    }

    const { data: memberships, error: membershipError } =
      await supabaseAdmin
        .from('unit_members')
        .select('unit_id')
        .eq('telegram_user_id', user.id)
        .eq('status', 'active')

    if (membershipError) {
      throw membershipError
    }

    const unitIds = (memberships ?? []).map(item => item.unit_id)

    if (unitIds.length === 0) {
      return NextResponse.json({
        success: true,
        requests: [],
      })
    }

    const { data: pending, error: pendingError } =
      await supabaseAdmin
        .from('unit_members')
        .select('id, unit_id, created_at')
        .in('unit_id', unitIds)
        .eq('status', 'pending')
        .order('created_at')

    if (pendingError) {
      throw pendingError
    }

    const requests = []

    for (const item of pending ?? []) {
      const { data: unit } = await supabaseAdmin
        .from('units')
        .select('unit_type, unit_number')
        .eq('id', item.unit_id)
        .single()

      const { data: member } = await supabaseAdmin
        .from('unit_members')
        .select('telegram_user_id')
        .eq('id', item.id)
        .single()

      let firstName = 'Жилец'

      if (member) {
        const { data: telegramUser } = await supabaseAdmin
          .from('telegram_users')
          .select('first_name')
          .eq('id', member.telegram_user_id)
          .single()

        firstName = telegramUser?.first_name || firstName
      }

      requests.push({
        id: item.id,
        unitId: item.unit_id,
        unitType: unit?.unit_type,
        unitNumber: unit?.unit_number,
        firstName,
      })
    }

    return NextResponse.json({
      success: true,
      requests,
    })
  } catch (error) {
    console.error('Ошибка загрузки заявок:', error)

    return NextResponse.json(
      { success: false, error: 'Не удалось загрузить заявки' },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()

    const user = await getTelegramUser(body?.initData)

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Не удалось проверить Telegram' },
        { status: 401 }
      )
    }

    const requestId = Number(body?.requestId)
    const action = body?.action

    if (
      !Number.isInteger(requestId) ||
      requestId < 1 ||
      !['approve', 'reject'].includes(action)
    ) {
      return NextResponse.json(
        { success: false, error: 'Некорректные данные заявки' },
        { status: 400 }
      )
    }

    const { data: pending, error: pendingError } =
      await supabaseAdmin
        .from('unit_members')
        .select('id, unit_id, status')
        .eq('id', requestId)
        .eq('status', 'pending')
        .single()

    if (pendingError || !pending) {
      return NextResponse.json(
        { success: false, error: 'Заявка уже обработана или не найдена' },
        { status: 404 }
      )
    }

    const { data: activeMembership, error: activeError } =
      await supabaseAdmin
        .from('unit_members')
        .select('id')
        .eq('unit_id', pending.unit_id)
        .eq('telegram_user_id', user.id)
        .eq('status', 'active')
        .maybeSingle()

    if (activeError) {
      throw activeError
    }

    if (!activeMembership) {
      return NextResponse.json(
        { success: false, error: 'Только первый жилец может обработать заявку' },
        { status: 403 }
      )
    }

    if (action === 'approve') {
      const { error: updateError } = await supabaseAdmin
        .from('unit_members')
        .update({ status: 'active' })
        .eq('id', requestId)
        .eq('status', 'pending')

      if (updateError) {
        throw updateError
      }

      return NextResponse.json({
        success: true,
        message: 'Второй жилец успешно подтверждён',
      })
    }

    const { error: deleteError } = await supabaseAdmin
      .from('unit_members')
      .delete()
      .eq('id', requestId)
      .eq('status', 'pending')

    if (deleteError) {
      throw deleteError
    }

    return NextResponse.json({
      success: true,
      message: 'Заявка отклонена',
    })
  } catch (error) {
    console.error('Ошибка обработки заявки:', error)

    return NextResponse.json(
      { success: false, error: 'Не удалось обработать заявку' },
      { status: 500 }
    )
  }
}