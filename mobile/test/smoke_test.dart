import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:meditech/screens.dart';
import 'package:meditech/store.dart';

void main() {
  testWidgets('all production screens build without exceptions', (t) async {
    SharedPreferences.setMockInitialValues({});
    await store.load();
    store.enterDemo();
    t.view.physicalSize = const Size(1080, 2200);
    t.view.devicePixelRatio = 2.75;
    addTearDown(t.view.reset);

    final screens = <String, Widget>{
      'onboarding': const Onboarding(),
      'auth': const AuthScreen(),
      'shell': const Shell(),
      'home': const Scaffold(body: HomeTab()),
      'records': const Scaffold(body: RecordsTab()),
      'chat': const Scaffold(body: ChatTab()),
      'access': const Scaffold(body: AccessTab()),
      'profile': const Scaffold(body: ProfileTab()),
      'recordDetail': RecordDetail(store.records.first),
    };

    for (final e in screens.entries) {
      await t.pumpWidget(MaterialApp(home: e.value));
      await t.pump(const Duration(milliseconds: 250));
      expect(t.takeException(), isNull, reason: e.key);
    }
  });

  test('demo access request approval and revocation update grants', () async {
    SharedPreferences.setMockInitialValues({});
    await store.load();
    store.enterDemo();
    expect(store.pendingRequestCount, 1);

    final req = store.accessRequests.first;
    expect(await store.decideAccessRequest(req.id, 'approve', level: 'write'), isNull);
    expect(store.pendingRequestCount, 0);
    expect(store.orgGrants.any((g) => g.orgId == req.orgId && g.active && g.level == 'write'), true);

    expect(await store.revokeOrganization(req.orgId), isNull);
    expect(store.orgGrants.any((g) => g.orgId == req.orgId && g.active), false);
  });

  testWidgets('auth screen keeps demo button and server url button', (t) async {
    SharedPreferences.setMockInitialValues({});
    await store.load();
    await t.pumpWidget(const MaterialApp(home: AuthScreen()));
    expect(find.text('Explore demo preview'), findsOneWidget);
    expect(find.textContaining('Server:'), findsOneWidget);
  });
}
