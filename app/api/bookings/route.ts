import { NextResponse } from 'next/server'
import { validate, parse } from '@tma.js/init-data-node'
import { supabaseAdmin } from '@/app/lib/supabase'

export const runtime = 'nodejs'

// Загрузка занятости беседок
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const from = searchParams.get('from')
    const to = searchParams.get('to')

    if (!from || !to) {
      return NextResponse.json(
        { success: false, error: 'Не указаны даты' },
        { status: 400 }
      )
    }

    const { data, error } = await supabaseAdmin
      .from('bookings')
      .select('booking_date, start_time, end_time, gazebo_number')
      .eq('status', 'active')
      .gte('booking_date', from)
      .lte('booking_date', to)
      .order('booking_date')
      .order('start_time')

    if (error) {
      console.error('Ошибка Supabase:', error)

      return NextResponse.json(
        { success: false, error: 'Не удалось загрузить бронирования' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      bookings: data ?? [],
    })
  } catch (error) {
    console.error('Ошибка API:', error)

    return NextResponse.json(
      { success: false, error: 'Внутренняя ошибка сервера' },
      { status: 500 }
    )
  }
}

// Создание бронирования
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

    const {
      initData,
      unitId,
      bookingDate,
      startTime,
      durationHours,
    } = body

    if (
      typeof initData !== 'string' ||
      !initData ||
      !Number.isInteger(Number(unitId)) ||
      Number(unitId) <= 0 ||
      typeof bookingDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(bookingDate) ||
      typeof startTime !== 'string' ||
      !/^\d{2}:\d{2}$/.test(startTime) ||
      !Number.isInteger(durationHours)
    ) {
      return NextResponse.json(
        { success: false, error: 'Проверьте переданные данные бронирования' },
        { status: 400 }
      )
    }

    // Проверяем подлинность данных Telegram
    validate(initData, botToken, { expiresIn: 3600 })

    const telegramData = parse(initData)
    const telegramUser = telegramData.user

    if (!telegramUser?.id) {
      return NextResponse.json(
        { success: false, error: 'Не удалось определить пользователя Telegram' },
        { status: 401 }
      )
    }

    // Создаём бронь через защищённую функцию Supabase
    const { data, error } = await supabaseAdmin.rpc(
      'create_gazebo_booking',
      {
        p_telegram_user_id: String(telegramUser.id),
        p_unit_id: Number(unitId),
        p_booking_date: bookingDate,
        p_start_time: startTime,
        p_duration_hours: durationHours,
      }
    )

    if (error) {
      console.error('Ошибка создания брони:', error)

      return NextResponse.json(
        {
          success: false,
          error: 'Не удалось создать бронирование. Проверьте ограничения и привязку помещения.',
        },
        { status: 400 }
      )
    }

    return NextResponse.json({
      success: true,
      booking: data,
    })
  } catch (error) {
    console.error('Ошибка создания бронирования:', error)

    return NextResponse.json(
      {
        success: false,
        error: 'Не удалось проверить запрос или создать бронирование.',
      },
      { status: 401 }
    )
  }
}