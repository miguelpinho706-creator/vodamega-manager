import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}

const durations = new Set([1, 7, 15, 30, 60, 90, 365])
const phonePattern = /^\+?2588[2-7]\d{7}$/
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)

  const authorization = request.headers.get('Authorization')
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return reply({ error: 'Authentication required' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    console.error('Required Supabase function environment is missing')
    return reply({ error: 'Admin service is not configured' }, 500)
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: authData, error: authError } = await adminClient.auth.getUser(token)
  if (authError || !authData.user) return reply({ error: 'Invalid or expired session' }, 401)

  const { data: actor, error: actorError } = await adminClient
    .from('profiles')
    .select('id, role, blocked, expires_at')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (actorError) {
    console.error('Unable to verify administrator profile', actorError.message)
    return reply({ error: 'Could not verify administrator access' }, 500)
  }
  if (!actor || actor.role !== 'admin' || actor.blocked || new Date(actor.expires_at).getTime() <= Date.now()) {
    return reply({ error: 'Active administrator authorization required' }, 403)
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return reply({ error: 'Request body must be valid JSON' }, 400)
  }

  const action = body.action
  const userId = body.user_id
  let resultMessage = 'Account updated.'

  if (action === 'create') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    const phone = typeof body.phone_number === 'string' ? body.phone_number.replace(/[\s-]/g, '') : ''
    const days = Number(body.days)
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: 'Enter a valid email address' }, 400)
    if (password.length < 8) return reply({ error: 'Temporary password must be at least 8 characters' }, 400)
    if (!phonePattern.test(phone)) return reply({ error: 'Enter a valid Mozambique mobile number' }, 400)
    if (!durations.has(days)) return reply({ error: 'Unsupported access duration' }, 400)

    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: false,
      user_metadata: { phone_number: phone },
    })
    if (createError || !created.user) return reply({ error: createError?.message ?? 'Could not create account' }, 400)

    const { error: grantError } = await userClient.rpc('admin_grant_access', {
      p_user_id: created.user.id,
      p_days: days,
    })
    if (grantError) {
      const { error: cleanupError } = await adminClient.auth.admin.deleteUser(created.user.id)
      if (cleanupError) console.error('Failed to clean up incomplete user creation', cleanupError.message)
      return reply({ error: `Account was not created: ${grantError.message}` }, 403)
    }

    const { error: logError } = await adminClient.from('activity_logs').insert({
      actor_id: actor.id,
      subject_user_id: created.user.id,
      action: 'user_created',
      details: { email, initial_access_days: days },
    })
    if (logError) console.error('User was created but the creation audit entry could not be stored', logError.message)
    resultMessage = 'User created and access assigned.'
  } else if (action === 'delete') {
    if (typeof userId !== 'string' || !uuidPattern.test(userId)) return reply({ error: 'Invalid user id' }, 400)
    if (userId === actor.id) return reply({ error: 'You cannot delete your own administrator account' }, 400)
    const { data: target, error: targetError } = await adminClient
      .from('profiles')
      .select('email, role')
      .eq('id', userId)
      .maybeSingle()
    if (targetError) return reply({ error: 'Could not verify target account' }, 500)
    if (!target) return reply({ error: 'User account not found' }, 404)
    if (target.role === 'admin') return reply({ error: 'Administrator accounts cannot be deleted here' }, 403)
    const { error: auditError } = await adminClient.from('activity_logs').insert({
      actor_id: actor.id,
      action: 'user_deleted',
      details: { user_id: userId, email: target.email },
    })
    if (auditError) {
      console.error('Could not record account deletion audit entry', auditError.message)
      return reply({ error: 'Account was not deleted because the audit entry could not be stored' }, 500)
    }
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(userId)
    if (deleteError) return reply({ error: deleteError.message }, 400)
    resultMessage = 'User account deleted.'
  } else {
    if (typeof userId !== 'string' || !uuidPattern.test(userId)) return reply({ error: 'Invalid user id' }, 400)
    if (userId === actor.id && (action === 'block' || action === 'permission')) {
      return reply({ error: 'You cannot change access on your own administrator account' }, 400)
    }

    if (action === 'grant') {
      const days = Number(body.days)
      if (!durations.has(days)) return reply({ error: 'Unsupported access duration' }, 400)
      const { error } = await userClient.rpc('admin_grant_access', { p_user_id: userId, p_days: days })
      if (error) return reply({ error: error.message }, 403)
      resultMessage = `${days} days of access assigned.`
    } else if (action === 'block') {
      if (typeof body.blocked !== 'boolean') return reply({ error: 'A blocked state is required' }, 400)
      const { error } = await userClient.rpc('admin_set_blocked', { p_user_id: userId, p_blocked: body.blocked })
      if (error) return reply({ error: error.message }, 403)
      resultMessage = body.blocked ? 'Account blocked.' : 'Account unblocked.'
    } else if (action === 'permission') {
      if (typeof body.can_transfer !== 'boolean') return reply({ error: 'A permission value is required' }, 400)
      const { error } = await userClient.rpc('admin_set_transfer_permission', {
        p_user_id: userId,
        p_enabled: body.can_transfer,
      })
      if (error) return reply({ error: error.message }, 403)
      resultMessage = 'Transfer permission updated.'
    } else {
      return reply({ error: 'Unsupported administrative action' }, 400)
    }
  }

  const { data: users, error: listError } = await adminClient
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })
  if (listError) {
    console.error('Action completed but refreshed profile list failed', listError.message)
    return reply({ error: 'Action completed, but the user list could not be refreshed' }, 500)
  }
  return reply({ message: resultMessage, users })
})
