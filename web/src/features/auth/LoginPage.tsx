import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, Building2, Check, ChevronDown, Eye, EyeOff, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/AuthContext';
import { getErrorMessage } from '../../api/client';
import { Button, Dialog, DialogContent, DialogHeader, Field, Input } from '../../components/ui';

const schema = z.object({ username: z.string().trim().min(2, 'Enter your username (at least 2 characters).'), password: z.string().min(1, 'Enter your password.'), organizationType: z.string().optional(), remember_me: z.boolean().optional() });
type FormValues = z.infer<typeof schema>;

export function LoginPage() {
  const [role, setRole] = useState<'organization' | 'admin'>('organization');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const { signIn, enterDemo } = useAuth();
  const navigate = useNavigate();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { organizationType: 'hospital' } });
  async function submit(values: FormValues) {
    setError('');
    try { await signIn(role, values.username, values.password, values.organizationType, Boolean(values.remember_me)); navigate(role === 'admin' ? '/admin/organizations' : '/workspace', { replace: true }); }
    catch (e) { setError(getErrorMessage(e)); }
  }
  function demo() { enterDemo(role); navigate(role === 'admin' ? '/admin/organizations' : '/workspace', { replace: true }); }
  return <div className="login-page">
    <section className="login-story">
      <div className="story-grid"/><div className="story-orbit orbit-one"/><div className="story-orbit orbit-two"/>
      <div className="story-brand"><div className="brand-mark brand-mark-large"><span/><span/><span/><span/></div><div className="brand-name brand-name-light">Medi<span>Tech</span></div></div>
      <div className="story-copy"><div className="story-eyebrow"><span className="eyebrow-line"/> CONNECTED CLINICAL CARE</div><h1>Better context.<br/><em>Clearer care.</em></h1><p>A secure workspace that brings patient history, diagnostics and care teams into one clinical view.</p><div className="story-points"><div><span className="check-ring"><Check size={13}/></span><span>One connected patient record</span></div><div><span className="check-ring"><Check size={13}/></span><span>Access designed around care teams</span></div><div><span className="check-ring"><Check size={13}/></span><span>AI insights, clearly identified</span></div></div></div>
      <div className="story-bottom"><span><ShieldCheck size={15}/> Protected health information</span><span>MEDITECH · CLINICAL WORKSPACE</span></div>
    </section>
    <section className="login-panel"><div className="login-mobile-brand"><div className="brand-mark"><span/><span/><span/><span/></div><div className="brand-name">Medi<span>Tech</span></div></div><div className="login-form-wrap"><div className="login-heading"><div className="form-kicker"><LockKeyhole size={13}/> ACCOUNT ACCESS</div><h2>Sign in to your workspace</h2><p>Sign in as an organization to access patients and charts, or as an administrator for organization and audit tools.</p></div>
      <div className="role-switch" role="tablist" aria-label="Sign-in type"><button className={role === 'organization' ? 'role-active' : ''} onClick={() => { setRole('organization'); setError(''); }} role="tab" aria-selected={role === 'organization'}><Building2 size={17}/> Organization</button><button className={role === 'admin' ? 'role-active' : ''} onClick={() => { setRole('admin'); setError(''); }} role="tab" aria-selected={role === 'admin'}><ShieldCheck size={17}/> Admin</button></div>
      <form className="login-form" onSubmit={handleSubmit(submit)} noValidate>
        {role === 'organization' && <Field label="Organization type"><div className="select-wrap"><select className="input select-input" {...register('organizationType')}><option value="hospital">Hospital</option><option value="clinic">Clinic</option><option value="laboratory_center">Laboratory center</option></select><ChevronDown size={16}/></div></Field>}
        <Field label="Username" error={errors.username?.message}><Input autoComplete="username" placeholder="Enter your username" type="text" {...register('username')}/></Field>
        <Field label="Password" error={errors.password?.message}><div className="password-wrap"><Input autoComplete="current-password" placeholder="Enter your password" type={showPassword ? 'text' : 'password'} {...register('password')}/><button type="button" className="password-toggle" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div></Field>
        <div className="login-options"><label className="remember-option"><input type="checkbox" {...register('remember_me')}/> <span>Keep me signed in</span></label><button type="button" className="text-link" onClick={() => setRecoveryOpen(true)}>Forgot password?</button></div>
        {error && <div className="login-error" role="alert"><span>!</span>{error}</div>}
        <Button className="login-submit" type="submit" disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in securely'}{!isSubmitting && <ArrowRight size={17}/>}</Button>
      </form>
      <div className="login-divider"><span/> <small>OR PREVIEW THE WORKSPACE</small> <span/></div>
      <button className="demo-link" onClick={demo}><span className="demo-spark"><Sparkles size={16}/></span><span><strong>Explore sample workspace</strong><small>Sample records only · no data is saved</small></span><ArrowRight size={16}/></button>
      <div className="login-trust"><LockKeyhole size={14}/> Sign-in is verified by the MediTech service.</div>
      </div><Dialog open={recoveryOpen} onOpenChange={setRecoveryOpen}><DialogContent className="dialog-narrow"><DialogHeader title="Reset your password" description="Password recovery is managed by your organization administrator."/><p>Contact your organization administrator to reset your credentials. No reset request has been sent from this screen.</p><div className="dialog-actions"><Button variant="outline" onClick={()=>setRecoveryOpen(false)}>Close</Button></div></DialogContent></Dialog><div className="login-legal"><span>© {new Date().getFullYear()} MediTech Clinical Systems</span><span>Privacy <i/> Security <i/> Support</span></div>
    </section>
  </div>;
}
