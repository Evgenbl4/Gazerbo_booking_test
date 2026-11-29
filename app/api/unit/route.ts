import { NextResponse } from 'next/server'
import { validate, parse } from '@tma.js/init-data-node'
import { supabaseAdmin } from '@/app/lib/supabase'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN

    if (!botToken) {
      return NextResponse.json(
        { success: false, error: 'Токен бота не настроен' },
        { status: 500 }
      )
    }

    const body = await request.json()

    const { initData, unitType, unitNumber } = body

    if (
      typeof initData !== 'string' ||
      !initData ||
      !['flat', 'apartment'].includes(unitType) ||
      !Number.isInteger(Number(unitNumber)) ||
      Number(unitNumber) < 1
    ) {
      return NextResponse.json(
        { success: false, error: 'Проверьте выбранное помещение' },
        { status: 400 }
      )
    }

    const number = Number(unitNumber)

    const maxNumber = unitType === 'flat' ? 136 : 56

    if (number > maxNumber) {
      return NextResponse.json(
        { success: false, error: 'Такого помещения не существует' },
        { status: 400 }
      )
    }

    validate(initData, botToken, { expiresIn: 3600 })

    const telegramData = parse(initData)
    const telegramUser = telegramData.user

    if (!telegramUser?.id) {
      return NextResponse.json(
        { success: false, error: 'Не удалось определить Telegram-пользователя' },
        { status: 401 }
      )
    }

    const { data: user, error: userError } = await supabaseAdmin
      .from('telegram_users')
      .select('id')
      .eq('telegram_id', telegramUser.id)
      .single()

    if (userError || !user) {
      return NextResponse.json(
        { success: false, error: 'Пользователь не найден. Откройте приложение заново.' },
        { status: 404 }
      )
    }

    const { data: unit, error: unitError } = await supabaseAdmin
      .from('units')
      .select('id')
      .eq('unit_type', unitType)
      .eq('unit_number', number)
      .single()

    if (unitError || !unit) {
      return NextResponse.json(
        { success: false, error: 'Помещение не найдено' },
        { status: 404 }
      )
    }

    const { data: existing, error: existingError } = await supabaseAdmin
      .from('unit_members')
      .select('id, status')
      .eq('unit_id', unit.id)
      .eq('telegram_user_id', user.id)
      .maybeSingle()

    if (existingError) {
      console.error('Ошибка проверки привязки:', existingError)

      return NextResponse.json(
        { success: false, error: 'Не удалось проверить привязку' },
        { status: 500 }
      )
    }

    if (existing) {
      return NextResponse.json({
        success: true,
        status: existing.status,
        message:
          existing.status === 'active'
            ? 'Ваш аккаунт уже привязан к этому помещению'
            : 'Ваша заявка уже ожидает подтверждения',
      })
    }

    const { count, error: countError } = await supabaseAdmin
      .from('unit_members')
      .select('id', { count: 'exact', head: true })
      .eq('unit_id', unit.id)
      .in('status', ['active', 'pending'])

    if (countError) {
      console.error('Ошибка проверки жильцов:', countError)

      return NextResponse.json(
        { success: false, error: 'Не удалось проверить помещение' },
        { status: 500 }
      )
    }

    if ((count ?? 0) >= 2) {
      return NextResponse.json(
        { success: false, error: 'К этому помещению уже привязаны два аккаунта' },
        { status: 409 }
      )
    }

    const status = (count ?? 0) === 0 ? 'active' : 'pending'

    const { error: insertError } = await supabaseAdmin
      .from('unit_members')
      .insert({
        unit_id: unit.id,
        telegram_user_id: user.id,
        status,
      })

    if (insertError) {
      console.error('Ошибка создания привязки:', insertError)

      return NextResponse.json(
        { success: false, error: 'Не удалось создать привязку. Возможно, аккаунт уже связан с другим помещением.' },
        { status: 409 }
      )
    }

    return NextResponse.json({
      success: true,
      status,
      message:
        status === 'active'
          ? 'Помещение успешно привязано к вашему аккаунту'
          : 'Заявка отправлена. Ожидается подтверждение первого жильца',
    })
  } catch (error) {
    console.error('Ошибка привязки помещения:', error)

    return NextResponse.json(
      { success: false, error: 'Не удалось проверить данные Telegram' },
      { status: 401 }
    )
  }
}