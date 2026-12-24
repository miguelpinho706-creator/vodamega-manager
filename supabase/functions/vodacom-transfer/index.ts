import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getVodacomAdapter } from '../_shared/vodacom.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}

const phonePattern = /^\+?2588[2-7]\d{7}$/

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)

  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return reply({ error: 'Authentication required' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Required Supabase function environment is missing')
    return reply({ error: 'Transfer service is not configured' }, 500)
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await service.auth.getUser(token)
  if (authError || !authData.user) return reply({ error: 'Invalid or expired session' }, 401)

  const { data: profile, error: profileError } = await service
    .from('profiles')
    .select('blocked, expires_at, can_transfer')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (profileError) {
    console.error('Unable to verify transfer account', profileError.message)
    return reply({ error: 'Could not verify account access' }, 500)
  }
  if (!profile || profile.blocked || new Date(profile.expires_at).getTime() <= Date.now()) {
    return reply({ error: 'Active account access is required' }, 403)
  }
  if (!profile.can_transfer) return reply({ error: 'Transfer permission is disabled for this account' }, 403)

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return reply({ error: 'Request body must be valid JSON' }, 400)
  }

  const from = typeof body.from === 'string' ? body.from.replace(/[\s-]/g, '') : ''
  const to = typeof body.to === 'string' ? body.to.replace(/[\s-]/g, '') : ''
  const amountMb = Number(body.amount_mb)
  if (!phonePattern.test(from) || !phonePattern.test(to)) {
    return reply({ error: 'Enter valid Mozambique mobile numbers' }, 400)
  }
  if (from === to) return reply({ error: 'Sender and recipient must be different numbers' }, 400)
  if (!Number.isSafeInteger(amountMb) || amountMb <= 0) {
    return reply({ error: 'Transfer amount must be a positive whole number of MB' }, 400)
  }

  const { data: linkedNumber, error: numberError } = await service
    .from('linked_phone_numbers')
    .select('id')
    .eq('user_id', authData.user.id)
    .eq('phone_number', from)
    .maybeSingle()
  if (numberError) {
    console.error('Unable to verify sender number', numberError.message)
    return reply({ error: 'Could not verify sender number' }, 500)
  }
  if (!linkedNumber) return reply({ error: 'Sender must be a number linked to your account' }, 403)

  try {
    const adapter = getVodacomAdapter()
    const result = await adapter.transfer({ userId: authData.user.id, from, to, amountMb })
    if (!result.providerReference || !['pending', 'completed'].includes(result.status)) {
      console.error('Vodacom adapter returned an invalid transfer result')
      return reply({ error: 'Provider response was invalid; transfer status is unknown' }, 502)
    }

    const { error: insertError } = await service.from('transactions').insert({
      user_id: authData.user.id,
      description: 'Vodacom data transfer',
      phone_number: to,
      amount: amountMb,
      status: result.status,
      provider_reference: result.providerReference,
    })
    if (insertError) {
      console.error('Provider result received, but transaction record could not be stored', insertError.message)
      return reply({ error: 'Provider response received, but the transaction record could not be saved' }, 500)
    }
    return reply({ status: result.status, reference: result.providerReference })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Authorized Vodacom integration is unavailable'
    return reply({ error: message }, 503)
  }
})
