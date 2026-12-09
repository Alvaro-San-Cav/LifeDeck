-- handle_new_user es un trigger de auth.users: nadie tiene que poder ejecutarlo a mano.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
