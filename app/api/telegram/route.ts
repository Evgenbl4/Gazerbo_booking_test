import { NextResponse } from 'next/server'
import { validate, parse } from '@tma.js/init-data-node'
import { supabaseAdmin } from '@/app/lib/supabase'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN

    if (!botToken) {
      return NextResponse.json(
        { success: false, error: 'Токен бота не настроен на сервере' },
        { status: 500 }
      )
    }

    const body = await request.json()
    const initData = body?.initData

    if (typeof initData !== 'string' || !initData) {
      return NextResponse.json(
        { success: false, error: 'Данные Telegram не переданы' },
        { status: 400 }
      )
    }

    validate(initData, botToken, { expiresIn: 3600 })

    const telegramData = parse(initData)
    const user = telegramData.user

    if (!user?.id) {
      return NextResponse.json(
        { success: false, error: 'Не удалось определить пользователя Telegram' },
        { status: 401 }
      )
    }

    const { error } = await supabaseAdmin
      .from('telegram_users')
      .upsert(
        {
          telegram_id: user.id,
          first_name: user.first_name,
          username: user.username ?? null,
        },
        { onConflict: 'telegram_id' }
      )

    if (error) {
      console.error('Ошибка сохранения пользователя:', error)

      return NextResponse.json(
        { success: false, error: 'Не удалось сохранить пользователя' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      user: {
        telegramId: user.id,
        firstName: user.first_name,
        username: user.username ?? null,
      },
    })
  } catch (error) {
    console.error('Ошибка проверки Telegram:', error)

    return NextResponse.json(
      {
        success: false,
        error: 'Проверка Telegram не пройдена. Откройте приложение заново.',
      },
      { status: 401 }
    )
  }
}