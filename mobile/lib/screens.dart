import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'api.dart';
import 'store.dart';

const aqua = Color(0xFF22D3C5);
const royal = Color(0xFF2563EB);
const indigo = Color(0xFF4F46E5);
const navy = Color(0xFF0B1B3F);
const green = Color(0xFF10B981);
const red = Color(0xFFEF4444);
const cloud = Color(0xFFF4F7FC);
const brand = LinearGradient(
  colors: [aqua, royal, indigo],
  begin: Alignment.topLeft,
  end: Alignment.bottomRight,
);

const recordKindIcons = <String, IconData>{
  'Visit': Icons.local_hospital,
  'Diagnosis': Icons.assignment_outlined,
  'Lab': Icons.biotech,
  'Scan': Icons.image_search,
  'Condition': Icons.monitor_heart_outlined,
  'Allergy': Icons.warning_amber_rounded,
};

// ---------- Shared Widgets ----------
class Logo extends StatelessWidget {
  final double size;
  const Logo({super.key, this.size = 72});

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          gradient: brand,
          borderRadius: BorderRadius.circular(size * .3),
          boxShadow: [BoxShadow(color: aqua.withValues(alpha: .4), blurRadius: 24, offset: const Offset(0, 10))],
        ),
        child: Icon(Icons.favorite, color: Colors.white, size: size * .5),
      );
}

class Splash extends StatelessWidget {
  const Splash({super.key});

  @override
  Widget build(BuildContext context) => const Scaffold(
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Logo(size: 96),
              SizedBox(height: 20),
              Text('MediTech', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: navy)),
            ],
          ),
        ),
      );
}

class GradButton extends StatelessWidget {
  final String label;
  final VoidCallback? onTap;
  const GradButton({super.key, required this.label, required this.onTap});

  @override
  Widget build(BuildContext context) => Opacity(
        opacity: onTap == null ? 0.6 : 1.0,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(20),
          child: Container(
            height: 54,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              gradient: brand,
              borderRadius: BorderRadius.circular(20),
              boxShadow: [BoxShadow(color: royal.withValues(alpha: .28), blurRadius: 16, offset: const Offset(0, 6))],
            ),
            child: Text(label, style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700)),
          ),
        ),
      );
}

Widget inputField(
  TextEditingController c,
  String label, {
  int lines = 1,
  TextInputType? type,
  IconData? icon,
  bool obscure = false,
  String? hint,
}) =>
    Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: TextField(
        controller: c,
        maxLines: lines,
        keyboardType: type,
        obscureText: obscure,
        decoration: InputDecoration(
          labelText: label,
          hintText: hint,
          prefixIcon: icon == null ? null : Icon(icon),
        ),
      ),
    );

Widget pageTitle(String text, {Widget? trailing}) => Padding(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
      child: Row(
        children: [
          Expanded(child: Text(text, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800))),
          if (trailing != null) trailing,
        ],
      ),
    );

Widget sectionHeader(String text, {Widget? trailing}) => Padding(
      padding: const EdgeInsets.fromLTRB(0, 18, 0, 10),
      child: Row(
        children: [
          Expanded(child: Text(text, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800))),
          if (trailing != null) trailing,
        ],
      ),
    );

Widget infoBanner(IconData icon, String title, String body, {Color color = royal}) => Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: color.withValues(alpha: .12), borderRadius: BorderRadius.circular(14)),
                child: Icon(icon, color: color),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                    const SizedBox(height: 4),
                    Text(body, style: TextStyle(color: Colors.grey.shade600, height: 1.35)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );

Widget emptyView(IconData icon, String msg) => Center(
      child: Padding(
        padding: const EdgeInsets.all(36),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(22),
              decoration: BoxDecoration(color: aqua.withValues(alpha: .15), shape: BoxShape.circle),
              child: Icon(icon, size: 44, color: aqua),
            ),
            const SizedBox(height: 16),
            Text(msg, textAlign: TextAlign.center, style: TextStyle(color: Colors.grey.shade600, fontSize: 15)),
          ],
        ),
      ),
    );

class AiSummaryCard extends StatelessWidget {
  final String title;
  final String text;
  const AiSummaryCard({super.key, required this.title, required this.text});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: indigo.withValues(alpha: .08),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: indigo.withValues(alpha: .28)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.auto_awesome, color: indigo, size: 20),
                const SizedBox(width: 8),
                Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.w800))),
              ],
            ),
            const SizedBox(height: 8),
            Text(text, style: const TextStyle(height: 1.45)),
            const SizedBox(height: 10),
            Text(
              'AI-generated · Non-authoritative. This explains your record and is not a medical diagnosis or treatment advice.',
              style: TextStyle(fontSize: 11.5, color: Colors.grey.shade600),
            ),
          ],
        ),
      );
}

Future<void> showServerUrlDialog(BuildContext context) async {
  final ctrl = TextEditingController(text: store.apiBaseUrl);
  final next = await showDialog<String>(
    context: context,
    builder: (c) => AlertDialog(
      title: const Text('Backend server URL'),
      content: TextField(
        controller: ctrl,
        decoration: const InputDecoration(hintText: 'https://meditech-xnsy.onrender.com/api/v1'),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(c, ctrl.text), child: const Text('Save')),
      ],
    ),
  );
  if (next != null && next.trim().isNotEmpty) {
    store.setApiBaseUrl(next);
  }
}

// ---------- Onboarding ----------
class Onboarding extends StatefulWidget {
  const Onboarding({super.key});
  @override
  State<Onboarding> createState() => _OnboardingState();
}

class _OnboardingState extends State<Onboarding> {
  final pc = PageController();
  int page = 0;
  final slides = const [
    (
      Icons.folder_shared,
      'Your unified medical record',
      'View visits, diagnoses, medications, allergies, conditions, lab & scan results, and medical files from all authorized providers.',
    ),
    (
      Icons.verified_user,
      'You control provider access',
      'Approve or reject hospital, clinic, and lab access requests, adjust read/write permissions, or revoke access at any time.',
    ),
    (
      Icons.auto_awesome,
      'AI summaries & private assistant',
      'Generate plain-language summaries for your lab results and PDF files, and ask questions using your de-identified records.',
    ),
  ];

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Column(
            children: [
              Expanded(
                child: PageView(
                  controller: pc,
                  onPageChanged: (i) => setState(() => page = i),
                  children: [
                    for (final s in slides)
                      Padding(
                        padding: const EdgeInsets.all(32),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Container(
                              width: 150,
                              height: 150,
                              decoration: const BoxDecoration(gradient: brand, shape: BoxShape.circle),
                              child: Icon(s.$1, color: Colors.white, size: 74),
                            ),
                            const SizedBox(height: 36),
                            Text(s.$2, textAlign: TextAlign.center, style: const TextStyle(fontSize: 25, fontWeight: FontWeight.w800)),
                            const SizedBox(height: 12),
                            Text(s.$3, textAlign: TextAlign.center, style: TextStyle(fontSize: 15.5, color: Colors.grey.shade600, height: 1.4)),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  for (int i = 0; i < 3; i++)
                    AnimatedContainer(
                      duration: const Duration(milliseconds: 250),
                      margin: const EdgeInsets.all(4),
                      width: page == i ? 24 : 8,
                      height: 8,
                      decoration: BoxDecoration(color: page == i ? aqua : Colors.grey.shade300, borderRadius: BorderRadius.circular(8)),
                    ),
                ],
              ),
              Padding(
                padding: const EdgeInsets.all(24),
                child: GradButton(
                  label: page == 2 ? 'Get started' : 'Next',
                  onTap: () {
                    if (page < 2) {
                      pc.nextPage(duration: const Duration(milliseconds: 300), curve: Curves.easeOut);
                    } else {
                      store.completeOnboarding();
                    }
                  },
                ),
              ),
            ],
          ),
        ),
      );
}

// ---------- Auth ----------
class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});
  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool signup = false;
  bool busy = false;
  final nationalId = TextEditingController();
  final fullName = TextEditingController();
  final username = TextEditingController();
  final password = TextEditingController();
  String? err;

  @override
  void dispose() {
    nationalId.dispose();
    fullName.dispose();
    username.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (busy) return;
    final u = username.text.trim();
    final p = password.text;
    if (u.length < 2) {
      setState(() => err = 'Username must be at least 2 characters.');
      return;
    }
    if (p.length < 10) {
      setState(() => err = 'Password must be at least 10 characters.');
      return;
    }
    if (signup && nationalId.text.trim().isEmpty) {
      setState(() => err = 'Enter your National ID to register or claim your record.');
      return;
    }
    setState(() {
      busy = true;
      err = null;
    });
    final msg = signup
        ? await store.registerRemote(
            nationalId: nationalId.text,
            username: u,
            password: p,
            fullName: fullName.text,
          )
        : await store.loginRemote(username: u, password: p);
    if (!mounted) return;
    setState(() {
      busy = false;
      err = msg;
    });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.all(24),
            children: [
              const SizedBox(height: 16),
              const Center(child: Logo(size: 80)),
              const SizedBox(height: 16),
              Center(
                child: Text(
                  signup ? 'Create or claim account' : 'Patient sign in',
                  style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800),
                ),
              ),
              const SizedBox(height: 6),
              Center(
                child: Text(
                  signup
                      ? 'Use your National ID to create a new account or claim a temporary hospital record.'
                      : 'Access your medical records, provider permissions, and AI assistant.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.grey.shade600),
                ),
              ),
              const SizedBox(height: 24),
              if (signup) ...[
                inputField(nationalId, 'National ID', icon: Icons.badge_outlined),
                inputField(fullName, 'Full name (optional)', icon: Icons.person_outline),
              ],
              inputField(username, 'Username', icon: Icons.alternate_email),
              inputField(password, 'Password (min 10 characters)', icon: Icons.lock_outline, obscure: true),
              if (err != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(err!, style: const TextStyle(color: red, fontWeight: FontWeight.w600)),
                ),
              GradButton(
                label: busy ? 'Connecting…' : (signup ? 'Sign up / Claim record' : 'Sign in'),
                onTap: busy ? null : _submit,
              ),
              TextButton(
                onPressed: busy ? null : () => setState(() { signup = !signup; err = null; }),
                child: Text(signup ? 'I already have an account' : 'Create account / Claim record'),
              ),
              const Divider(height: 28),
              OutlinedButton.icon(
                onPressed: busy ? null : () => store.enterDemo(),
                icon: const Icon(Icons.science_outlined),
                label: const Text('Explore demo preview'),
              ),
              const SizedBox(height: 8),
              TextButton.icon(
                onPressed: () async {
                  await showServerUrlDialog(context);
                  if (mounted) setState(() {});
                },
                icon: const Icon(Icons.dns_outlined, size: 18),
                label: Text('Server: ${store.apiBaseUrl}', overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12)),
              ),
            ],
          ),
        ),
      );
}

// ---------- Shell ----------
class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int idx = 0;

  void _syncTab() {
    if (mounted) setState(() => idx = shellTab.value);
  }

  @override
  void initState() {
    super.initState();
    idx = shellTab.value;
    shellTab.addListener(_syncTab);
  }

  @override
  void dispose() {
    shellTab.removeListener(_syncTab);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: store,
      builder: (context, _) {
        final pages = [
          HomeTab(key: ValueKey('home_${store.records.length}_${store.pendingRequestCount}_${store.syncing}')),
          RecordsTab(key: ValueKey('records_${store.records.length}_${store.files.length}')),
          const ChatTab(),
          const AccessTab(),
          const ProfileTab(),
        ];
        final pending = store.pendingRequestCount;
        return Scaffold(
          body: SafeArea(
            child: AnimatedSwitcher(
              duration: const Duration(milliseconds: 180),
              child: KeyedSubtree(key: ValueKey(idx), child: pages[idx]),
            ),
          ),
          bottomNavigationBar: NavigationBar(
            selectedIndex: idx,
            onDestinationSelected: (v) => shellTab.value = v,
            destinations: [
              const NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home, color: aqua), label: 'Home'),
              const NavigationDestination(icon: Icon(Icons.folder_outlined), selectedIcon: Icon(Icons.folder, color: aqua), label: 'Records'),
              const NavigationDestination(icon: Icon(Icons.auto_awesome_outlined), selectedIcon: Icon(Icons.auto_awesome, color: aqua), label: 'Assistant'),
              NavigationDestination(
                icon: Badge(isLabelVisible: pending > 0, label: Text('$pending'), child: const Icon(Icons.verified_user_outlined)),
                selectedIcon: Badge(isLabelVisible: pending > 0, label: Text('$pending'), child: const Icon(Icons.verified_user, color: aqua)),
                label: 'Access',
              ),
              const NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person, color: aqua), label: 'Profile'),
            ],
          ),
        );
      },
    );
  }
}

// ---------- Home Tab ----------
class HomeTab extends StatelessWidget {
  const HomeTab({super.key});

  @override
  Widget build(BuildContext context) {
    final h = DateTime.now().hour;
    final greet = h < 12 ? 'Good morning' : (h < 18 ? 'Good afternoon' : 'Good evening');
    final displayName = store.profile.fullName.isNotEmpty
        ? store.profile.fullName.split(' ').first
        : (store.profile.username.isNotEmpty ? store.profile.username : 'Patient');
    final pendingReqs = store.accessRequests.where((r) => r.status == 'pending').toList();
    final activeGrants = store.orgGrants.where((g) => g.active).toList();
    final activeMeds = store.activeMedications;

    return RefreshIndicator(
      onRefresh: () => store.syncAll(),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(greet, style: TextStyle(color: Colors.grey.shade600)),
                    Text(displayName, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800)),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Sync with server',
                onPressed: store.syncing ? null : () => store.syncAll(),
                icon: store.syncing
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.refresh),
              ),
              IconButton(
                tooltip: 'Access requests',
                onPressed: () => shellTab.value = 3,
                icon: Badge(
                  isLabelVisible: pendingReqs.isNotEmpty,
                  label: Text('${pendingReqs.length}'),
                  child: const Icon(Icons.notifications_outlined, size: 26),
                ),
              ),
            ],
          ),
          if (store.demo) ...[
            const SizedBox(height: 12),
            infoBanner(
              Icons.science_outlined,
              'Demo preview mode',
              'Showing sample records locally. Sign out and sign in with a patient account to use the live backend.',
              color: Colors.orange,
            ),
          ],
          if (store.syncError != null) ...[
            const SizedBox(height: 12),
            infoBanner(Icons.cloud_off, 'Sync issue', store.syncError!, color: red),
          ],
          if (pendingReqs.isNotEmpty) ...[
            const SizedBox(height: 12),
            for (final req in pendingReqs) _PendingRequestBanner(req: req),
          ],
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              gradient: brand,
              borderRadius: BorderRadius.circular(26),
              boxShadow: [BoxShadow(color: royal.withValues(alpha: .28), blurRadius: 22, offset: const Offset(0, 10))],
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Health Overview', style: TextStyle(color: Colors.white70, fontWeight: FontWeight.w600)),
                const SizedBox(height: 14),
                Row(
                  children: [
                    _stat('${store.records.length}', 'Records'),
                    _stat('${store.files.length}', 'Files'),
                    _stat('${activeMeds.length}', 'Active meds'),
                    _stat('${activeGrants.length}', 'Providers'),
                  ],
                ),
              ],
            ),
          ),
          if (store.allergies.isNotEmpty || store.conditions.isNotEmpty) ...[
            sectionHeader('Conditions & Allergies'),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (store.allergies.isNotEmpty) ...[
                      const Text('Allergies', style: TextStyle(fontWeight: FontWeight.w700, color: red)),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: [
                          for (final a in store.allergies)
                            Chip(
                              avatar: const Icon(Icons.warning_amber_rounded, size: 16, color: red),
                              label: Text(a.title),
                            ),
                        ],
                      ),
                    ],
                    if (store.allergies.isNotEmpty && store.conditions.isNotEmpty) const SizedBox(height: 12),
                    if (store.conditions.isNotEmpty) ...[
                      const Text('Conditions', style: TextStyle(fontWeight: FontWeight.w700, color: royal)),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: [
                          for (final c in store.conditions)
                            Chip(
                              avatar: const Icon(Icons.monitor_heart_outlined, size: 16, color: royal),
                              label: Text(c.title),
                            ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
          sectionHeader(
            'Active Medications',
            trailing: store.medications.isNotEmpty
                ? Text('${activeMeds.length} active', style: TextStyle(color: Colors.grey.shade600, fontSize: 12))
                : null,
          ),
          if (activeMeds.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Text('No active medications on file.', style: TextStyle(color: Colors.grey.shade600)),
              ),
            )
          else
            for (final m in activeMeds.take(4)) _MedCard(m),
          sectionHeader(
            'Latest Records',
            trailing: TextButton(onPressed: () => shellTab.value = 1, child: const Text('View all')),
          ),
          if (store.records.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Text(
                  'No clinical records yet. Authorized hospitals, clinics, and labs will add records here.',
                  style: TextStyle(color: Colors.grey.shade600),
                ),
              ),
            )
          else
            for (final r in store.records.take(4)) _RecordCard(r),
        ],
      ),
    );
  }

  Widget _stat(String value, String label) => Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(value, style: const TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w800)),
            Text(label, style: const TextStyle(color: Colors.white70, fontSize: 11.5)),
          ],
        ),
      );
}

class _PendingRequestBanner extends StatefulWidget {
  final AccessReq req;
  const _PendingRequestBanner({required this.req});
  @override
  State<_PendingRequestBanner> createState() => _PendingRequestBannerState();
}

class _PendingRequestBannerState extends State<_PendingRequestBanner> {
  bool busy = false;

  Future<void> _decide(String decision, {String? level}) async {
    setState(() => busy = true);
    final err = await store.decideAccessRequest(widget.req.id, decision, level: level);
    if (!mounted) return;
    setState(() => busy = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(err ?? (decision == 'approve' ? 'Granted $level access to ${widget.req.orgName}' : 'Rejected request from ${widget.req.orgName}'))),
    );
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Card(
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
            side: BorderSide(color: royal.withValues(alpha: .35)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.verified_user, color: royal, size: 20),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        '${widget.req.orgName} requested access',
                        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text('Choose whether to grant Read, Read & Write, or reject this request.', style: TextStyle(color: Colors.grey.shade600, fontSize: 13)),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    FilledButton(
                      onPressed: busy ? null : () => _decide('approve', level: 'read'),
                      child: const Text('Allow read'),
                    ),
                    FilledButton.tonal(
                      onPressed: busy ? null : () => _decide('approve', level: 'write'),
                      child: const Text('Allow read & write'),
                    ),
                    OutlinedButton(
                      onPressed: busy ? null : () => _decide('reject'),
                      child: const Text('Reject'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
}

class _MedCard extends StatelessWidget {
  final MedicationItem m;
  const _MedCard(this.m);

  @override
  Widget build(BuildContext context) {
    final subtitleParts = <String>[
      if (m.dose.isNotEmpty) m.dose,
      if (m.route.isNotEmpty) m.route,
      if (m.frequency.isNotEmpty) m.frequency,
    ];
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Card(
        child: ListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          leading: CircleAvatar(
            backgroundColor: (m.isActive ? aqua : Colors.grey).withValues(alpha: .2),
            child: Icon(Icons.medication, color: m.isActive ? royal : Colors.grey),
          ),
          title: Text(m.name, style: const TextStyle(fontWeight: FontWeight.w700)),
          subtitle: Text('${subtitleParts.isEmpty ? 'Details on file' : subtitleParts.join(' · ')}\n${m.organization}'),
          isThreeLine: true,
          trailing: Chip(
            label: Text(m.status, style: const TextStyle(fontSize: 11)),
            visualDensity: VisualDensity.compact,
          ),
        ),
      ),
    );
  }
}

class _RecordCard extends StatelessWidget {
  final ClinicalRecord r;
  const _RecordCard(this.r);

  @override
  Widget build(BuildContext context) {
    final isAbnormal = ['high', 'low', 'critical', 'abnormal'].contains(r.abnormality.toLowerCase());
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Card(
        child: ListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          leading: CircleAvatar(
            backgroundColor: (isAbnormal ? red : aqua).withValues(alpha: .18),
            child: Icon(recordKindIcons[r.kind] ?? Icons.description, color: isAbnormal ? red : royal),
          ),
          title: Text(r.title, style: const TextStyle(fontWeight: FontWeight.w700)),
          subtitle: Text('${r.organization}\n${r.kind} · ${r.date.isEmpty ? 'Date not provided' : r.date}'),
          isThreeLine: true,
          trailing: const Icon(Icons.chevron_right),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordDetail(r))),
        ),
      ),
    );
  }
}

// ---------- Records & Files Tab ----------
class RecordsTab extends StatefulWidget {
  const RecordsTab({super.key});
  @override
  State<RecordsTab> createState() => _RecordsTabState();
}

class _RecordsTabState extends State<RecordsTab> {
  String q = '';
  String filter = 'All';

  static const filters = ['All', 'Visit', 'Diagnosis', 'Lab', 'Scan', 'Medication', 'Condition', 'Allergy', 'Files'];

  @override
  Widget build(BuildContext context) {
    final queryLower = q.toLowerCase();
    final filteredRecords = store.records.where((r) {
      if (filter == 'Files' || filter == 'Medication') return false;
      final kindOk = filter == 'All' || r.kind == filter;
      final qOk = queryLower.isEmpty ||
          '${r.title} ${r.organization} ${r.details} ${r.measuredValue}'.toLowerCase().contains(queryLower);
      return kindOk && qOk;
    }).toList();

    final filteredMeds = store.medications.where((m) {
      if (filter != 'All' && filter != 'Medication') return false;
      return queryLower.isEmpty || '${m.name} ${m.dose} ${m.frequency} ${m.organization}'.toLowerCase().contains(queryLower);
    }).toList();

    final filteredFiles = store.files.where((f) {
      if (filter != 'All' && filter != 'Files') return false;
      return queryLower.isEmpty || '${f.filename} ${f.mediaType}'.toLowerCase().contains(queryLower);
    }).toList();

    final isEmptyAll = filteredRecords.isEmpty && filteredMeds.isEmpty && filteredFiles.isEmpty;

    return Column(
      children: [
        pageTitle(
          'Records & Files',
          trailing: IconButton(
            onPressed: store.syncing ? null : () => store.syncAll(),
            icon: const Icon(Icons.refresh),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: TextField(
            onChanged: (v) => setState(() => q = v),
            decoration: const InputDecoration(hintText: 'Search records, medications, or files', prefixIcon: Icon(Icons.search)),
          ),
        ),
        SizedBox(
          height: 54,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            children: [
              for (final f in filters)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(f),
                    selected: filter == f,
                    selectedColor: aqua.withValues(alpha: .35),
                    onSelected: (_) => setState(() => filter = f),
                  ),
                ),
            ],
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: () => store.syncAll(),
            child: isEmptyAll
                ? ListView(
                    children: [
                      const SizedBox(height: 60),
                      emptyView(Icons.folder_open, 'No matching records or files.\nAuthorized providers add official records to your chart.'),
                    ],
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(20, 4, 20, 28),
                    children: [
                      if (filteredFiles.isNotEmpty) ...[
                        sectionHeader('Medical Files (${filteredFiles.length})'),
                        for (final f in filteredFiles) _FileCard(file: f),
                      ],
                      if (filteredMeds.isNotEmpty) ...[
                        sectionHeader('Medications (${filteredMeds.length})'),
                        for (final m in filteredMeds) _MedCard(m),
                      ],
                      if (filteredRecords.isNotEmpty) ...[
                        sectionHeader('Clinical Records (${filteredRecords.length})'),
                        for (final r in filteredRecords) _RecordCard(r),
                      ],
                    ],
                  ),
          ),
        ),
      ],
    );
  }
}

class _FileCard extends StatefulWidget {
  final MedicalFile file;
  const _FileCard({required this.file});
  @override
  State<_FileCard> createState() => _FileCardState();
}

class _FileCardState extends State<_FileCard> {
  bool downloading = false;
  bool summarizing = false;

  Future<void> _downloadAndView() async {
    if (store.demo) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('File downloads require a live backend connection.')),
      );
      return;
    }
    setState(() => downloading = true);
    try {
      final downloaded = await store.api.downloadFile(widget.file.id, fallbackName: widget.file.filename);
      if (!mounted) return;
      if (downloaded.contentType.startsWith('image/')) {
        await showDialog(
          context: context,
          builder: (c) => Dialog(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                AppBar(
                  title: Text(downloaded.filename, style: const TextStyle(fontSize: 15)),
                  automaticallyImplyLeading: false,
                  actions: [IconButton(icon: const Icon(Icons.close), onPressed: () => Navigator.pop(c))],
                ),
                Flexible(
                  child: InteractiveViewer(
                    child: Image.memory(downloaded.bytes, fit: BoxFit.contain),
                  ),
                ),
              ],
            ),
          ),
        );
      } else {
        final outFile = File('${Directory.systemTemp.path}/${downloaded.filename}');
        await outFile.writeAsBytes(downloaded.bytes);
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Downloaded ${downloaded.filename} (${widget.file.formattedSize})')),
        );
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => downloading = false);
    }
  }

  Future<void> _summarize() async {
    setState(() => summarizing = true);
    final err = await store.summarizeFile(widget.file);
    if (!mounted) return;
    setState(() => summarizing = false);
    if (err != null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final f = widget.file;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  CircleAvatar(
                    backgroundColor: indigo.withValues(alpha: .14),
                    child: Icon(f.isPdf ? Icons.picture_as_pdf : Icons.image_outlined, color: indigo),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(f.filename, style: const TextStyle(fontWeight: FontWeight.w700)),
                        Text('${f.mediaType} · ${f.formattedSize} · ${f.uploadedAt}', style: TextStyle(fontSize: 12, color: Colors.grey.shade600)),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: downloading ? null : _downloadAndView,
                    icon: downloading
                        ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                        : Icon(f.isImage ? Icons.visibility_outlined : Icons.download_outlined, size: 17),
                    label: Text(f.isImage ? 'View image' : 'Download'),
                  ),
                  if (f.isPdf)
                    FilledButton.tonalIcon(
                      onPressed: summarizing ? null : _summarize,
                      icon: summarizing
                          ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                          : const Icon(Icons.auto_awesome, size: 17),
                      label: Text(f.summary.isEmpty ? 'AI summary' : 'Refresh summary'),
                    ),
                ],
              ),
              if (f.summary.isNotEmpty) ...[
                const SizedBox(height: 12),
                AiSummaryCard(title: 'PDF AI Summary', text: f.summary),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

// ---------- Record Detail ----------
class RecordDetail extends StatefulWidget {
  final ClinicalRecord r;
  const RecordDetail(this.r, {super.key});
  @override
  State<RecordDetail> createState() => _RecordDetailState();
}

class _RecordDetailState extends State<RecordDetail> {
  bool summarizing = false;
  String? err;

  ClinicalRecord get r => widget.r;

  Future<void> _summarize() async {
    setState(() {
      summarizing = true;
      err = null;
    });
    final e = await store.summarizeResult(r);
    if (!mounted) return;
    setState(() {
      summarizing = false;
      err = e;
    });
  }

  Widget _row(String k, String v) => v.isEmpty
      ? const SizedBox.shrink()
      : Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(width: 110, child: Text(k, style: TextStyle(color: Colors.grey.shade600))),
              Expanded(child: Text(v, style: const TextStyle(fontWeight: FontWeight.w600))),
            ],
          ),
        );

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          title: Text(r.kind),
          actions: [
            IconButton(
              icon: const Icon(Icons.copy_outlined),
              onPressed: () {
                Clipboard.setData(ClipboardData(
                  text: '${r.title} (${r.kind})\nProvider: ${r.organization}\nDate: ${r.date}\n${r.measuredValue.isNotEmpty ? 'Value: ${r.measuredValue} ${r.unit}\n' : ''}${r.details}',
                ));
                ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Record copied to clipboard')));
              },
            ),
          ],
        ),
        body: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        CircleAvatar(
                          backgroundColor: aqua.withValues(alpha: .2),
                          child: Icon(recordKindIcons[r.kind] ?? Icons.description, color: royal),
                        ),
                        const SizedBox(width: 12),
                        Expanded(child: Text(r.title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800))),
                      ],
                    ),
                    const SizedBox(height: 14),
                    _row('Category', r.kind),
                    _row('Provider', r.organization),
                    _row('Date', r.date),
                    _row('Status', r.status),
                    if (r.measuredValue.isNotEmpty) _row('Measured', '${r.measuredValue} ${r.unit}'.trim()),
                    _row('Reference', r.referenceRange),
                    _row('Flag', r.abnormality),
                    _row('Details', r.details),
                  ],
                ),
              ),
            ),
            if (r.summary.isNotEmpty) ...[
              const SizedBox(height: 14),
              AiSummaryCard(title: 'Plain-language AI Summary', text: r.summary),
            ],
            if (r.canSummarize) ...[
              const SizedBox(height: 12),
              if (err != null) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(err!, style: const TextStyle(color: red))),
              FilledButton.tonalIcon(
                onPressed: summarizing ? null : _summarize,
                icon: summarizing
                    ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.auto_awesome),
                label: Text(r.summary.isEmpty ? 'Generate AI summary' : 'Refresh AI summary'),
              ),
            ],
            const SizedBox(height: 14),
            infoBanner(
              Icons.lock_outline,
              'Official read-only record',
              'Records are maintained by your care organizations. Patients cannot edit official medical findings.',
              color: Colors.blueGrey,
            ),
            TextButton.icon(
              onPressed: () {
                store.pendingChatPrompt = 'Can you explain my ${r.title} record?';
                shellTab.value = 2;
                Navigator.pop(context);
              },
              icon: const Icon(Icons.auto_awesome),
              label: const Text('Ask the AI assistant about this record'),
            ),
          ],
        ),
      );
}

// ---------- AI Assistant Tab ----------
class ChatTab extends StatefulWidget {
  const ChatTab({super.key});
  @override
  State<ChatTab> createState() => _ChatTabState();
}

class _ChatTabState extends State<ChatTab> {
  final ctrl = TextEditingController();
  final sc = ScrollController();
  bool sending = false;

  @override
  void initState() {
    super.initState();
    _bootstrapChat();
  }

  @override
  void dispose() {
    ctrl.dispose();
    sc.dispose();
    super.dispose();
  }

  Future<void> _bootstrapChat() async {
    if (!store.demo && store.activeConversationId != null && store.chatMessages.isEmpty) {
      await store.loadConversation(store.activeConversationId!);
    }
    if (store.pendingChatPrompt != null) {
      final p = store.pendingChatPrompt!;
      store.pendingChatPrompt = null;
      WidgetsBinding.instance.addPostFrameCallback((_) => _send(p));
    }
  }

  Future<void> _send(String text) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty || sending) return;
    ctrl.clear();
    setState(() => sending = true);
    _scrollToBottom();
    await store.sendChat(trimmed);
    if (!mounted) return;
    setState(() => sending = false);
    _scrollToBottom();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (sc.hasClients) {
        sc.animateTo(sc.position.maxScrollExtent + 160, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
      }
    });
  }

  void _openConversationsSheet() {
    showModalBottomSheet(
      context: context,
      builder: (c) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.all(16),
          children: [
            Row(
              children: [
                const Expanded(child: Text('Conversations', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800))),
                FilledButton.tonalIcon(
                  onPressed: () async {
                    Navigator.pop(c);
                    await store.startNewConversation();
                  },
                  icon: const Icon(Icons.add, size: 18),
                  label: const Text('New chat'),
                ),
              ],
            ),
            const SizedBox(height: 10),
            if (store.conversations.isEmpty)
              const Padding(padding: EdgeInsets.all(16), child: Text('No conversations yet.')),
            for (final conv in store.conversations)
              ListTile(
                leading: Icon(
                  conv.id == store.activeConversationId ? Icons.chat_bubble : Icons.chat_bubble_outline,
                  color: conv.id == store.activeConversationId ? royal : Colors.grey,
                ),
                title: Text(conv.title?.isNotEmpty == true ? conv.title! : 'Conversation ${conv.id.substring(0, conv.id.length > 8 ? 8 : conv.id.length)}'),
                subtitle: Text(conv.createdAt.length >= 10 ? conv.createdAt.substring(0, 10) : conv.createdAt),
                onTap: () async {
                  Navigator.pop(c);
                  await store.loadConversation(conv.id);
                },
              ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final suggestions = const [
      'Summarize my medical records',
      'What are my active medications?',
      'Explain my latest lab results',
      'What allergies are on file?',
    ];
    return ListenableBuilder(
      listenable: store,
      builder: (context, _) => Column(
      children: [
        pageTitle(
          'AI Assistant',
          trailing: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              IconButton(
                tooltip: 'Conversations',
                onPressed: _openConversationsSheet,
                icon: const Icon(Icons.history),
              ),
              IconButton(
                tooltip: 'New conversation',
                onPressed: () => store.startNewConversation(),
                icon: const Icon(Icons.add_comment_outlined),
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: (store.demo ? Colors.orange : indigo).withValues(alpha: .12),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Row(
              children: [
                Icon(store.demo ? Icons.science : Icons.auto_awesome, size: 18, color: store.demo ? Colors.orange : indigo),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    store.demo
                        ? 'Demo preview mode · Sign in to chat with the live MediTech AI assistant.'
                        : 'Private patient AI assistant · Uses your de-identified records · Not medical advice.',
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
              ],
            ),
          ),
        ),
        Expanded(
          child: store.chatMessages.isEmpty
              ? emptyView(Icons.auto_awesome, 'Ask a question about your visits, medications, allergies, or lab results.')
              : ListView(
                  controller: sc,
                  padding: const EdgeInsets.all(20),
                  children: [
                    for (final m in store.chatMessages)
                      Align(
                        alignment: m.user ? Alignment.centerRight : Alignment.centerLeft,
                        child: Container(
                          constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * .8),
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            gradient: m.user ? brand : null,
                            color: m.user
                                ? null
                                : (Theme.of(context).brightness == Brightness.dark ? const Color(0xFF131E3A) : Colors.white),
                            borderRadius: BorderRadius.circular(20),
                            boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .05), blurRadius: 8)],
                          ),
                          child: Text(m.text, style: TextStyle(color: m.user ? Colors.white : null, height: 1.4)),
                        ),
                      ),
                    if (sending)
                      const Align(
                        alignment: Alignment.centerLeft,
                        child: Padding(padding: EdgeInsets.all(8), child: Text('Thinking…', style: TextStyle(color: Colors.grey))),
                      ),
                  ],
                ),
        ),
        SizedBox(
          height: 44,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            children: [
              for (final s in suggestions)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ActionChip(label: Text(s), onPressed: sending ? null : () => _send(s)),
                ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: ctrl,
                  onSubmitted: _send,
                  decoration: const InputDecoration(hintText: 'Ask about your records…'),
                ),
              ),
              const SizedBox(width: 8),
              IconButton.filled(
                style: IconButton.styleFrom(backgroundColor: royal),
                onPressed: sending ? null : () => _send(ctrl.text),
                icon: const Icon(Icons.send, color: Colors.white),
              ),
            ],
          ),
        ),
      ],
    ),
    );
  }
}

// ---------- Access & Providers Tab ----------
class AccessTab extends StatefulWidget {
  const AccessTab({super.key});
  @override
  State<AccessTab> createState() => _AccessTabState();
}

class _AccessTabState extends State<AccessTab> {
  String? busyId;

  Future<void> _decide(AccessReq req, String decision, {String? level}) async {
    setState(() => busyId = req.id);
    final err = await store.decideAccessRequest(req.id, decision, level: level);
    if (!mounted) return;
    setState(() => busyId = null);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(err ?? (decision == 'approve' ? 'Approved ${req.orgName} ($level)' : 'Rejected ${req.orgName}'))),
    );
  }

  Future<void> _changeLevel(OrgGrant g, String level) async {
    setState(() => busyId = g.orgId);
    final err = await store.grantOrganization(g.orgId, g.orgName, level);
    if (!mounted) return;
    setState(() => busyId = null);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(err ?? 'Updated ${g.orgName} access to $level')),
    );
  }

  Future<void> _revoke(OrgGrant g) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Revoke access?'),
        content: Text('${g.orgName} will no longer be able to view or add records. Existing medical records are preserved.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: red),
            onPressed: () => Navigator.pop(c, true),
            child: const Text('Revoke'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() => busyId = g.orgId);
    final err = await store.revokeOrganization(g.orgId);
    if (!mounted) return;
    setState(() => busyId = null);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(err ?? 'Revoked access for ${g.orgName}')),
    );
  }

  Future<void> _openGrantDialog() async {
    String query = '';
    List<PublicOrg> results = [];
    bool loading = true;
    String? dialogErr;

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (c) => StatefulBuilder(
        builder: (c, setSheet) {
          Future<void> fetch(String q) async {
            setSheet(() { loading = true; dialogErr = null; });
            try {
              final list = await store.searchOrganizations(q);
              setSheet(() { results = list; loading = false; });
            } catch (e) {
              setSheet(() { dialogErr = e.toString(); loading = false; });
            }
          }

          if (loading && results.isEmpty && dialogErr == null) {
            Future.microtask(() => fetch(query));
          }

          return SafeArea(
            child: Padding(
              padding: EdgeInsets.fromLTRB(20, 16, 20, MediaQuery.of(c).viewInsets.bottom + 16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text('Grant organization access', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 12),
                  TextField(
                    decoration: const InputDecoration(hintText: 'Search hospitals, clinics, or labs', prefixIcon: Icon(Icons.search)),
                    onChanged: (v) { query = v; fetch(v); },
                  ),
                  const SizedBox(height: 12),
                  if (dialogErr != null) Text(dialogErr!, style: const TextStyle(color: red)),
                  if (loading) const Padding(padding: EdgeInsets.all(20), child: CircularProgressIndicator()),
                  if (!loading)
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 320),
                      child: results.isEmpty
                          ? const Padding(padding: EdgeInsets.all(20), child: Text('No active organizations found.'))
                          : ListView.builder(
                              shrinkWrap: true,
                              itemCount: results.length,
                              itemBuilder: (_, i) {
                                final org = results[i];
                                return ListTile(
                                  title: Text(org.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                                  subtitle: Text(org.type.replaceAll('_', ' ')),
                                  trailing: Wrap(
                                    spacing: 6,
                                    children: [
                                      OutlinedButton(
                                        onPressed: () async {
                                          Navigator.pop(c);
                                          final err = await store.grantOrganization(org.id, org.name, 'read');
                                          if (!mounted) return;
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            SnackBar(content: Text(err ?? 'Granted read access to ${org.name}')),
                                          );
                                        },
                                        child: const Text('Read'),
                                      ),
                                      FilledButton(
                                        onPressed: () async {
                                          Navigator.pop(c);
                                          final err = await store.grantOrganization(org.id, org.name, 'write');
                                          if (!mounted) return;
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            SnackBar(content: Text(err ?? 'Granted write access to ${org.name}')),
                                          );
                                        },
                                        child: const Text('Write'),
                                      ),
                                    ],
                                  ),
                                );
                              },
                            ),
                    ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: store,
        builder: (context, _) {
          final pending = store.accessRequests.where((r) => r.status == 'pending').toList();
          final decided = store.accessRequests.where((r) => r.status != 'pending').toList();
          final activeGrants = store.orgGrants.where((g) => g.active).toList();
          final revokedGrants = store.orgGrants.where((g) => !g.active).toList();

          return RefreshIndicator(
      onRefresh: () => store.syncAll(),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 28),
        children: [
          pageTitle(
            'Access & Providers',
            trailing: IconButton(
              tooltip: 'Grant organization access',
              onPressed: _openGrantDialog,
              icon: const Icon(Icons.add_business_outlined),
            ),
          ),
          infoBanner(
            Icons.verified_user_outlined,
            'Patient-controlled permissions',
            'Organizations cannot view or add records without your approval. You can grant Read or Read & Write access, or revoke at any time.',
            color: royal,
          ),
          sectionHeader('Pending Requests (${pending.length})'),
          if (pending.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text('No pending access requests.', style: TextStyle(color: Colors.grey.shade600)),
              ),
            )
          else
            for (final req in pending)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(req.orgName, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                        const SizedBox(height: 4),
                        Text(
                          'Requested ${req.requestedAt.length >= 10 ? req.requestedAt.substring(0, 10) : req.requestedAt}',
                          style: TextStyle(color: Colors.grey.shade600, fontSize: 12),
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            FilledButton(
                              onPressed: busyId == req.id ? null : () => _decide(req, 'approve', level: 'read'),
                              child: const Text('Allow read'),
                            ),
                            FilledButton.tonal(
                              onPressed: busyId == req.id ? null : () => _decide(req, 'approve', level: 'write'),
                              child: const Text('Allow read & write'),
                            ),
                            OutlinedButton(
                              onPressed: busyId == req.id ? null : () => _decide(req, 'reject'),
                              child: const Text('Reject'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          sectionHeader(
            'Authorized Organizations (${activeGrants.length})',
            trailing: TextButton.icon(
              onPressed: _openGrantDialog,
              icon: const Icon(Icons.add, size: 16),
              label: const Text('Authorize'),
            ),
          ),
          if (activeGrants.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text('No active organization grants.', style: TextStyle(color: Colors.grey.shade600)),
              ),
            )
          else
            for (final g in activeGrants)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            CircleAvatar(backgroundColor: green.withValues(alpha: .15), child: const Icon(Icons.verified_user, color: green)),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(g.orgName, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                                  Text(
                                    'Level: ${g.level.toUpperCase()} · Since ${g.grantedAt.length >= 10 ? g.grantedAt.substring(0, 10) : g.grantedAt}',
                                    style: TextStyle(color: Colors.grey.shade600, fontSize: 12),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          children: [
                            OutlinedButton(
                              onPressed: busyId == g.orgId ? null : () => _changeLevel(g, g.level == 'write' ? 'read' : 'write'),
                              child: Text(g.level == 'write' ? 'Change to Read only' : 'Upgrade to Read & Write'),
                            ),
                            TextButton(
                              onPressed: busyId == g.orgId ? null : () => _revoke(g),
                              child: const Text('Revoke', style: TextStyle(color: red)),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          if (revokedGrants.isNotEmpty || decided.isNotEmpty) ...[
            sectionHeader('History'),
            for (final g in revokedGrants)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Card(
                  child: ListTile(
                    leading: CircleAvatar(backgroundColor: Colors.grey.withValues(alpha: .15), child: const Icon(Icons.history, color: Colors.grey)),
                    title: Text(g.orgName, style: const TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: Text('${g.level.toUpperCase()} · Revoked ${g.revokedAt != null && g.revokedAt!.length >= 10 ? g.revokedAt!.substring(0, 10) : ''}'),
                  ),
                ),
              ),
            for (final req in decided)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Card(
                  child: ListTile(
                    leading: Icon(
                      req.status == 'approved' ? Icons.check_circle_outline : Icons.cancel_outlined,
                      color: req.status == 'approved' ? green : red,
                    ),
                    title: Text(req.orgName),
                    subtitle: Text('Request ${req.status}${req.level != null ? ' (${req.level})' : ''}'),
                  ),
                ),
              ),
          ],
        ],
      ),
    );
        },
      );
}

// ---------- Profile Tab ----------
class ProfileTab extends StatelessWidget {
  const ProfileTab({super.key});

  Future<void> _editContact(BuildContext context) async {
    final p = store.profile;
    final nameCtrl = TextEditingController(text: p.fullName);
    final phoneCtrl = TextEditingController(text: p.phone);
    final emailCtrl = TextEditingController(text: p.email);
    final addressCtrl = TextEditingController(text: p.address);
    bool saving = false;
    String? err;

    await showDialog(
      context: context,
      builder: (c) => StatefulBuilder(
        builder: (c, setDlg) => AlertDialog(
          title: const Text('Edit contact details'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                inputField(nameCtrl, 'Full name', icon: Icons.person_outline),
                inputField(phoneCtrl, 'Phone', icon: Icons.phone_outlined, type: TextInputType.phone),
                inputField(emailCtrl, 'Email', icon: Icons.email_outlined, type: TextInputType.emailAddress),
                inputField(addressCtrl, 'Address', icon: Icons.home_outlined, lines: 2),
                if (err != null) Text(err!, style: const TextStyle(color: red, fontSize: 13)),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: saving ? null : () => Navigator.pop(c), child: const Text('Cancel')),
            FilledButton(
              onPressed: saving
                  ? null
                  : () async {
                      setDlg(() { saving = true; err = null; });
                      final e = await store.updateContactProfile(
                        fullName: nameCtrl.text,
                        phone: phoneCtrl.text,
                        email: emailCtrl.text,
                        address: addressCtrl.text,
                      );
                      if (e == null) {
                        if (c.mounted) Navigator.pop(c);
                      } else {
                        setDlg(() { saving = false; err = e; });
                      }
                    },
              child: Text(saving ? 'Saving…' : 'Save'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: store,
      builder: (context, _) {
        final p = store.profile;
        Widget row(String k, String v) => Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(width: 96, child: Text(k, style: TextStyle(color: Colors.grey.shade600))),
                  Expanded(child: Text(v.isEmpty ? 'Not provided' : v, style: const TextStyle(fontWeight: FontWeight.w600))),
                ],
              ),
            );

        return RefreshIndicator(
      onRefresh: () => store.syncAll(),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 28),
        children: [
          pageTitle('Profile'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Row(
                children: [
                  const Logo(size: 60),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(p.fullName.isNotEmpty ? p.fullName : p.username, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                        if (p.username.isNotEmpty) Text('@${p.username}', style: TextStyle(color: Colors.grey.shade600)),
                        const SizedBox(height: 6),
                        Chip(
                          label: Text(store.demo ? 'DEMO PREVIEW' : p.accountStatus.toUpperCase(), style: const TextStyle(fontSize: 11)),
                          visualDensity: VisualDensity.compact,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Expanded(child: Text('Contact information', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
                      TextButton.icon(
                        onPressed: () => _editContact(context),
                        icon: const Icon(Icons.edit_outlined, size: 17),
                        label: const Text('Edit'),
                      ),
                    ],
                  ),
                  row('Full name', p.fullName),
                  row('Phone', p.phone),
                  row('Email', p.email),
                  row('Address', p.address),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      Icon(Icons.lock_outline, size: 18, color: Colors.blueGrey),
                      SizedBox(width: 8),
                      Expanded(child: Text('Clinical summary (read-only)', style: TextStyle(fontWeight: FontWeight.w800))),
                    ],
                  ),
                  const SizedBox(height: 8),
                  row('Allergies', store.allergies.map((a) => a.title).join(', ')),
                  row('Conditions', store.conditions.map((c) => c.title).join(', ')),
                  row('Active meds', store.activeMedications.map((m) => m.name).join(', ')),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: ListTile(
              leading: const Icon(Icons.dns_outlined, color: royal),
              title: const Text('Backend server URL'),
              subtitle: Text(store.apiBaseUrl, overflow: TextOverflow.ellipsis),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => showServerUrlDialog(context),
            ),
          ),
          const SizedBox(height: 8),
          Card(
            child: SwitchListTile(
              secondary: const Icon(Icons.dark_mode, color: royal),
              title: const Text('Dark mode'),
              value: store.dark,
              onChanged: (v) => store.setDark(v),
            ),
          ),
          const SizedBox(height: 8),
          Card(
            child: ListTile(
              leading: const Icon(Icons.logout, color: red),
              title: const Text('Sign out', style: TextStyle(color: red, fontWeight: FontWeight.w700)),
              onTap: () => store.logOut(),
            ),
          ),
        ],
      ),
    );
      },
    );
  }
}
