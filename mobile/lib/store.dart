import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'api.dart';

class ClinicalRecord {
  final String id;
  final String kind; // Visit, Diagnosis, Lab, Scan, Condition, Allergy
  final String title;
  final String date;
  final String organization;
  final String details;
  final String status;
  final String measuredValue;
  final String unit;
  final String referenceRange;
  final String abnormality;
  String summary;

  ClinicalRecord({
    required this.id,
    required this.kind,
    required this.title,
    required this.date,
    required this.organization,
    this.details = '',
    this.status = '',
    this.measuredValue = '',
    this.unit = '',
    this.referenceRange = '',
    this.abnormality = '',
    this.summary = '',
  });

  bool get canSummarize => kind == 'Lab' || kind == 'Scan';
}

class MedicationItem {
  final String id;
  final String name;
  final String dose;
  final String route;
  final String frequency;
  final String status;
  final String organization;
  final String createdAt;

  MedicationItem({
    required this.id,
    required this.name,
    this.dose = '',
    this.route = '',
    this.frequency = '',
    this.status = 'active',
    this.organization = '',
    this.createdAt = '',
  });

  bool get isActive => status.toLowerCase() == 'active';
}

class MedicalFile {
  final String id;
  final String? resultId;
  final String filename;
  final String mediaType;
  final int sizeBytes;
  final String uploadedAt;
  String summary;

  MedicalFile({
    required this.id,
    this.resultId,
    required this.filename,
    required this.mediaType,
    required this.sizeBytes,
    required this.uploadedAt,
    this.summary = '',
  });

  bool get isPdf => mediaType.toLowerCase() == 'application/pdf';
  bool get isImage => mediaType.toLowerCase().startsWith('image/');

  String get formattedSize {
    if (sizeBytes < 1024) return '$sizeBytes B';
    if (sizeBytes < 1024 * 1024) return '${(sizeBytes / 1024).toStringAsFixed(1)} KB';
    return '${(sizeBytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }
}

class AccessReq {
  final String id;
  final String orgId;
  final String orgName;
  final String status;
  final String requestedAt;
  final String? level;

  AccessReq({
    required this.id,
    required this.orgId,
    required this.orgName,
    required this.status,
    required this.requestedAt,
    this.level,
  });

  factory AccessReq.fromJson(Map<String, dynamic> j) => AccessReq(
        id: (j['id'] ?? '').toString(),
        orgId: (j['organization_id'] ?? '').toString(),
        orgName: (j['organization_name'] ?? 'Organization').toString(),
        status: (j['status'] ?? 'pending').toString(),
        requestedAt: (j['requested_at'] ?? '').toString(),
        level: j['permission_level']?.toString(),
      );
}

class OrgGrant {
  final String grantId;
  final String orgId;
  final String orgName;
  final String level;
  final String grantedAt;
  final String? revokedAt;

  OrgGrant({
    required this.grantId,
    required this.orgId,
    required this.orgName,
    required this.level,
    required this.grantedAt,
    this.revokedAt,
  });

  bool get active => revokedAt == null || revokedAt!.isEmpty;

  factory OrgGrant.fromJson(Map<String, dynamic> j) => OrgGrant(
        grantId: (j['grant_id'] ?? '').toString(),
        orgId: (j['organization_id'] ?? '').toString(),
        orgName: (j['organization_name'] ?? 'Organization').toString(),
        level: (j['level'] ?? 'read').toString(),
        grantedAt: (j['granted_at'] ?? '').toString(),
        revokedAt: j['revoked_at']?.toString(),
      );
}

class PublicOrg {
  final String id;
  final String name;
  final String type;

  PublicOrg({required this.id, required this.name, required this.type});

  factory PublicOrg.fromJson(Map<String, dynamic> j) => PublicOrg(
        id: (j['id'] ?? '').toString(),
        name: (j['name'] ?? '').toString(),
        type: (j['type'] ?? '').toString(),
      );
}

class PatientProfile {
  String id;
  String fullName;
  String username;
  String phone;
  String email;
  String address;
  String accountStatus;

  PatientProfile({
    this.id = '',
    this.fullName = '',
    this.username = '',
    this.phone = '',
    this.email = '',
    this.address = '',
    this.accountStatus = 'claimed',
  });
}

class ChatConversation {
  final String id;
  final String? title;
  final String createdAt;

  ChatConversation({required this.id, this.title, required this.createdAt});

  factory ChatConversation.fromJson(Map<String, dynamic> j) => ChatConversation(
        id: (j['id'] ?? '').toString(),
        title: j['title']?.toString(),
        createdAt: (j['created_at'] ?? '').toString(),
      );
}

class ChatMsg {
  final bool user;
  final String text;
  final String createdAt;
  ChatMsg(this.user, this.text, {this.createdAt = ''});
}

class Store extends ChangeNotifier {
  late SharedPreferences sp;
  bool initialized = false;
  bool onboarded = false;
  bool dark = false;
  bool demo = false;
  bool loggedIn = false;
  bool syncing = false;
  String? syncError;

  String accessToken = '';
  String patientId = '';
  String apiBaseUrl = defaultApiBaseUrl;

  PatientProfile profile = PatientProfile();
  List<ClinicalRecord> records = [];
  List<MedicationItem> medications = [];
  List<MedicalFile> files = [];
  List<AccessReq> accessRequests = [];
  List<OrgGrant> orgGrants = [];
  List<ChatConversation> conversations = [];
  String? activeConversationId;
  List<ChatMsg> chatMessages = [];
  String? pendingChatPrompt;

  MediTechApi get api => MediTechApi(baseUrl: apiBaseUrl, accessToken: accessToken);

  int get pendingRequestCount => accessRequests.where((r) => r.status == 'pending').length;
  List<ClinicalRecord> get allergies => records.where((r) => r.kind == 'Allergy').toList();
  List<ClinicalRecord> get conditions => records.where((r) => r.kind == 'Condition').toList();
  List<MedicationItem> get activeMedications => medications.where((m) => m.isActive).toList();

  Future<void> load() async {
    sp = await SharedPreferences.getInstance();
    onboarded = sp.getBool('onboarded') ?? false;
    dark = sp.getBool('dark') ?? false;
    demo = sp.getBool('demo') ?? false;
    loggedIn = sp.getBool('loggedIn') ?? false;
    accessToken = sp.getString('accessToken') ?? '';
    patientId = sp.getString('patientId') ?? '';
    apiBaseUrl = sp.getString('apiBaseUrl') ?? defaultApiBaseUrl;
    profile.username = sp.getString('username') ?? '';
    profile.fullName = sp.getString('fullName') ?? '';
    activeConversationId = sp.getString('activeConversationId');
    initialized = true;

    if (loggedIn && demo) {
      _seedDemoData();
    } else if (loggedIn && accessToken.isNotEmpty && patientId.isNotEmpty) {
      await syncAll();
    } else {
      loggedIn = false;
    }
    notifyListeners();
  }

  void _persistPrefs() {
    sp.setBool('onboarded', onboarded);
    sp.setBool('dark', dark);
    sp.setBool('demo', demo);
    sp.setBool('loggedIn', loggedIn);
    sp.setString('accessToken', accessToken);
    sp.setString('patientId', patientId);
    sp.setString('apiBaseUrl', apiBaseUrl);
    sp.setString('username', profile.username);
    sp.setString('fullName', profile.fullName);
    if (activeConversationId != null) {
      sp.setString('activeConversationId', activeConversationId!);
    } else {
      sp.remove('activeConversationId');
    }
  }

  void completeOnboarding() {
    onboarded = true;
    _persistPrefs();
    notifyListeners();
  }

  void setDark(bool value) {
    dark = value;
    _persistPrefs();
    notifyListeners();
  }

  void setApiBaseUrl(String url) {
    final trimmed = url.trim();
    if (trimmed.isEmpty) return;
    apiBaseUrl = trimmed;
    _persistPrefs();
    notifyListeners();
  }

  void enterDemo() {
    demo = true;
    loggedIn = true;
    accessToken = '';
    patientId = 'demo-patient';
    syncError = null;
    _seedDemoData();
    _persistPrefs();
    notifyListeners();
  }

  void _seedDemoData() {
    profile = PatientProfile(
      id: 'demo-patient',
      fullName: 'Amina Rahman',
      username: 'amina_demo',
      phone: '+20 100 123 4567',
      email: 'amina@example.org',
      address: 'Cairo, Egypt',
      accountStatus: 'claimed',
    );
    records = [
      ClinicalRecord(
        id: 'demo-r1',
        kind: 'Lab',
        title: 'Complete Blood Count (CBC)',
        date: '2026-12-08',
        organization: 'Al Borg Laboratories',
        measuredValue: '13.8',
        unit: 'g/dL',
        referenceRange: '12.0 - 15.5 g/dL',
        abnormality: 'normal',
        summary: '[DEMO SUMMARY] Hemoglobin is 13.8 g/dL, within the listed reference range of 12.0 - 15.5 g/dL.',
      ),
      ClinicalRecord(
        id: 'demo-r2',
        kind: 'Scan',
        title: 'Chest X-Ray',
        date: '2026-11-21',
        organization: 'Cairo Scan Center',
        details: 'Clear lung fields, normal cardiac silhouette, no acute findings.',
      ),
      ClinicalRecord(
        id: 'demo-v1',
        kind: 'Visit',
        title: 'Annual check-up',
        date: '2026-11-15',
        organization: 'Cairo Medical Center',
        details: 'Routine physical exam. Discussed vitamin D supplementation.',
      ),
      ClinicalRecord(
        id: 'demo-d1',
        kind: 'Diagnosis',
        title: 'Mild Vitamin D insufficiency',
        date: '2026-11-15',
        organization: 'Cairo Medical Center',
        status: 'active',
      ),
      ClinicalRecord(
        id: 'demo-c1',
        kind: 'Condition',
        title: 'Mild asthma',
        date: '2024-04-10',
        organization: 'Cairo Medical Center',
        status: 'active',
      ),
      ClinicalRecord(
        id: 'demo-a1',
        kind: 'Allergy',
        title: 'Penicillin',
        date: '2023-02-01',
        organization: 'Cairo Medical Center',
        details: 'Reaction: skin rash · Severity: mild',
        status: 'active',
      ),
    ];
    medications = [
      MedicationItem(
        id: 'demo-m1',
        name: 'Vitamin D3',
        dose: '2000 IU',
        route: 'oral',
        frequency: 'Once daily',
        status: 'active',
        organization: 'Cairo Medical Center',
        createdAt: '2026-11-15',
      ),
      MedicationItem(
        id: 'demo-m2',
        name: 'Salbutamol Inhaler',
        dose: '100 mcg',
        route: 'inhalation',
        frequency: 'As needed',
        status: 'active',
        organization: 'Cairo Medical Center',
        createdAt: '2025-05-01',
      ),
    ];
    files = [
      MedicalFile(
        id: 'demo-f1',
        resultId: 'demo-r1',
        filename: 'cbc-report-2026.pdf',
        mediaType: 'application/pdf',
        sizeBytes: 245760,
        uploadedAt: '2026-12-08',
        summary: '[DEMO SUMMARY] Embedded text from sample CBC report.',
      ),
    ];
    accessRequests = [
      AccessReq(
        id: 'demo-req-1',
        orgId: 'demo-org-new',
        orgName: 'Nile Valley Clinic',
        status: 'pending',
        requestedAt: '2026-12-11',
      ),
    ];
    orgGrants = [
      OrgGrant(
        grantId: 'demo-g1',
        orgId: 'demo-org-1',
        orgName: 'Cairo Medical Center',
        level: 'write',
        grantedAt: '2026-10-01',
      ),
      OrgGrant(
        grantId: 'demo-g2',
        orgId: 'demo-org-2',
        orgName: 'Al Borg Laboratories',
        level: 'read',
        grantedAt: '2026-11-01',
      ),
    ];
    conversations = [
      ChatConversation(id: 'demo-conv-1', title: 'Sample conversation', createdAt: '2026-12-11'),
    ];
    activeConversationId = 'demo-conv-1';
    chatMessages = [
      ChatMsg(false, 'Hi! You are viewing Demo Preview mode. Sign in to connect to the live MediTech backend and AI assistant.'),
    ];
  }

  Future<String?> registerRemote({
    required String nationalId,
    required String username,
    required String password,
    String? fullName,
  }) async {
    try {
      final res = await api.registerPatient(
        nationalId: nationalId,
        username: username,
        password: password,
        fullName: fullName,
      );
      accessToken = (res['access_token'] ?? '').toString();
      patientId = (res['subject_id'] ?? '').toString();
      profile.username = username.trim();
      profile.fullName = (fullName != null && fullName.trim().isNotEmpty) ? fullName.trim() : username.trim();
      demo = false;
      loggedIn = true;
      activeConversationId = null;
      chatMessages = [];
      conversations = [];
      _persistPrefs();
      notifyListeners();
      await syncAll();
      return null;
    } on ApiException catch (e) {
      return e.message;
    } catch (e) {
      return e.toString();
    }
  }

  Future<String?> loginRemote({required String username, required String password}) async {
    try {
      final res = await api.loginPatient(username: username, password: password);
      accessToken = (res['access_token'] ?? '').toString();
      patientId = (res['subject_id'] ?? '').toString();
      profile.username = username.trim();
      profile.fullName = (res['label'] ?? username).toString();
      demo = false;
      loggedIn = true;
      activeConversationId = null;
      chatMessages = [];
      conversations = [];
      _persistPrefs();
      notifyListeners();
      await syncAll();
      return null;
    } on ApiException catch (e) {
      return e.message;
    } catch (e) {
      return e.toString();
    }
  }

  String _dateOnly(dynamic iso) {
    final s = (iso ?? '').toString();
    return s.length >= 10 ? s.substring(0, 10) : s;
  }

  Future<void> syncAll() async {
    if (demo) return;
    if (accessToken.isEmpty || patientId.isEmpty) return;
    syncing = true;
    syncError = null;
    notifyListeners();
    try {
      final results = await Future.wait([
        api.getProfile(),
        api.getHistory(patientId),
        api.getFiles(patientId),
        api.getAccessRequests(),
        api.getOrganizations(),
        api.listConversations(),
      ]);

      final me = results[0] as Map<String, dynamic>;
      final hist = results[1] as Map<String, dynamic>;
      final rawFiles = results[2] as List<Map<String, dynamic>>;
      final rawReqs = results[3] as List<Map<String, dynamic>>;
      final rawGrants = results[4] as List<Map<String, dynamic>>;
      final rawConvs = results[5] as List<Map<String, dynamic>>;

      profile = PatientProfile(
        id: (me['id'] ?? patientId).toString(),
        fullName: (me['full_name'] ?? '').toString(),
        username: profile.username,
        phone: (me['phone'] ?? '').toString(),
        email: (me['email'] ?? '').toString(),
        address: (me['address'] ?? '').toString(),
        accountStatus: (me['account_status'] ?? 'claimed').toString(),
      );

      final orgNames = <String, String>{
        for (final e in ((hist['organization_names'] as Map?) ?? {}).entries)
          e.key.toString(): e.value.toString(),
      };
      String orgName(dynamic id) => orgNames[id?.toString() ?? ''] ?? 'Care Organization';

      final summaryByResult = <String, String>{};
      final summaryByFile = <String, String>{};
      for (final s in (hist['summaries'] as List? ?? [])) {
        final m = s as Map;
        final text = (m['summary_text'] ?? '').toString();
        final rid = m['result_id']?.toString();
        final fid = m['file_id']?.toString();
        if (rid != null && rid.isNotEmpty && !summaryByResult.containsKey(rid)) {
          summaryByResult[rid] = text;
        }
        if (fid != null && fid.isNotEmpty && !summaryByFile.containsKey(fid)) {
          summaryByFile[fid] = text;
        }
      }

      final nextRecords = <ClinicalRecord>[];
      for (final v in (hist['visits'] as List? ?? [])) {
        final m = v as Map;
        nextRecords.add(ClinicalRecord(
          id: (m['id'] ?? '').toString(),
          kind: 'Visit',
          title: (m['reason'] ?? 'Clinical Visit').toString(),
          date: _dateOnly(m['occurred_at'] ?? m['created_at']),
          organization: orgName(m['organization_id']),
          details: (m['notes'] ?? '').toString(),
        ));
      }
      for (final d in (hist['diagnoses'] as List? ?? [])) {
        final m = d as Map;
        nextRecords.add(ClinicalRecord(
          id: (m['id'] ?? '').toString(),
          kind: 'Diagnosis',
          title: (m['description'] ?? 'Diagnosis').toString(),
          date: _dateOnly(m['diagnosed_at'] ?? m['created_at']),
          organization: orgName(m['organization_id']),
          status: (m['status'] ?? 'active').toString(),
        ));
      }
      for (final r in (hist['results'] as List? ?? [])) {
        final m = r as Map;
        final id = (m['id'] ?? '').toString();
        final isScan = m['result_type'] == 'scan';
        nextRecords.add(ClinicalRecord(
          id: id,
          kind: isScan ? 'Scan' : 'Lab',
          title: (m['test_name'] ?? 'Clinical Result').toString(),
          date: _dateOnly(m['reported_at'] ?? m['created_at']),
          organization: orgName(m['organization_id']),
          details: (m['narrative'] ?? '').toString(),
          measuredValue: (m['measured_value'] ?? '').toString(),
          unit: (m['unit'] ?? '').toString(),
          referenceRange: (m['reference_range'] ?? '').toString(),
          abnormality: (m['abnormality'] ?? '').toString(),
          summary: summaryByResult[id] ?? '',
        ));
      }
      for (final c in (hist['conditions'] as List? ?? [])) {
        final m = c as Map;
        nextRecords.add(ClinicalRecord(
          id: (m['id'] ?? '').toString(),
          kind: 'Condition',
          title: (m['name'] ?? 'Condition').toString(),
          date: _dateOnly(m['onset_date'] ?? m['created_at']),
          organization: orgName(m['organization_id']),
          status: (m['status'] ?? 'active').toString(),
        ));
      }
      for (final a in (hist['allergies'] as List? ?? [])) {
        final m = a as Map;
        final detailParts = <String>[
          if (m['reaction'] != null && m['reaction'].toString().isNotEmpty) 'Reaction: ${m['reaction']}',
          if (m['severity'] != null && m['severity'].toString().isNotEmpty) 'Severity: ${m['severity']}',
        ];
        nextRecords.add(ClinicalRecord(
          id: (m['id'] ?? '').toString(),
          kind: 'Allergy',
          title: (m['substance'] ?? 'Allergy').toString(),
          date: _dateOnly(m['created_at']),
          organization: orgName(m['organization_id']),
          details: detailParts.join(' · '),
          status: (m['status'] ?? 'active').toString(),
        ));
      }
      nextRecords.sort((a, b) => b.date.compareTo(a.date));

      final nextMeds = <MedicationItem>[
        for (final med in (hist['medications'] as List? ?? []))
          MedicationItem(
            id: ((med as Map)['id'] ?? '').toString(),
            name: (med['name'] ?? 'Medication').toString(),
            dose: (med['dose'] ?? '').toString(),
            route: (med['route'] ?? '').toString(),
            frequency: (med['frequency'] ?? '').toString(),
            status: (med['status'] ?? 'active').toString(),
            organization: orgName(med['organization_id']),
            createdAt: _dateOnly(med['created_at']),
          ),
      ];

      final nextFiles = <MedicalFile>[
        for (final f in rawFiles)
          MedicalFile(
            id: (f['id'] ?? '').toString(),
            resultId: f['result_id']?.toString(),
            filename: (f['filename'] ?? 'file').toString(),
            mediaType: (f['media_type'] ?? 'application/octet-stream').toString(),
            sizeBytes: (f['size_bytes'] is int) ? f['size_bytes'] as int : int.tryParse('${f['size_bytes']}') ?? 0,
            uploadedAt: _dateOnly(f['uploaded_at']),
            summary: summaryByFile[(f['id'] ?? '').toString()] ?? '',
          ),
      ];

      records = nextRecords;
      medications = nextMeds;
      files = nextFiles;
      accessRequests = rawReqs.map(AccessReq.fromJson).toList();
      orgGrants = rawGrants.map(OrgGrant.fromJson).toList();
      conversations = rawConvs.map(ChatConversation.fromJson).toList();

      if (activeConversationId != null && !conversations.any((c) => c.id == activeConversationId)) {
        activeConversationId = null;
      }
      if (activeConversationId == null && conversations.isNotEmpty) {
        activeConversationId = conversations.first.id;
      }

      _persistPrefs();
    } on ApiException catch (e) {
      if (e.statusCode == 401) {
        loggedIn = false;
        accessToken = '';
        patientId = '';
        _persistPrefs();
      } else {
        syncError = e.message;
      }
    } catch (e) {
      syncError = e.toString();
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  Future<String?> updateContactProfile({
    String? fullName,
    String? phone,
    String? email,
    String? address,
  }) async {
    if (demo) {
      profile = PatientProfile(
        id: profile.id,
        fullName: fullName ?? profile.fullName,
        username: profile.username,
        phone: phone ?? profile.phone,
        email: email ?? profile.email,
        address: address ?? profile.address,
        accountStatus: profile.accountStatus,
      );
      notifyListeners();
      return null;
    }
    try {
      await api.updateProfile(fullName: fullName, phone: phone, email: email, address: address);
      await syncAll();
      return null;
    } on ApiException catch (e) {
      return e.message;
    }
  }

  Future<String?> decideAccessRequest(String requestId, String decision, {String? level}) async {
    if (demo) {
      final idx = accessRequests.indexWhere((r) => r.id == requestId);
      if (idx != -1) {
        final req = accessRequests[idx];
        accessRequests[idx] = AccessReq(
          id: req.id,
          orgId: req.orgId,
          orgName: req.orgName,
          status: decision == 'approve' ? 'approved' : 'rejected',
          requestedAt: req.requestedAt,
          level: level,
        );
        if (decision == 'approve') {
          orgGrants.insert(
            0,
            OrgGrant(
              grantId: 'demo-grant-${DateTime.now().millisecondsSinceEpoch}',
              orgId: req.orgId,
              orgName: req.orgName,
              level: level ?? 'read',
              grantedAt: DateTime.now().toIso8601String().substring(0, 10),
            ),
          );
        }
        notifyListeners();
      }
      return null;
    }
    try {
      await api.decideAccessRequest(requestId, decision, level: level);
      await syncAll();
      return null;
    } on ApiException catch (e) {
      return e.message;
    }
  }

  Future<String?> grantOrganization(String orgId, String orgName, String level) async {
    if (demo) {
      orgGrants.removeWhere((g) => g.orgId == orgId && g.active);
      orgGrants.insert(
        0,
        OrgGrant(
          grantId: 'demo-grant-${DateTime.now().millisecondsSinceEpoch}',
          orgId: orgId,
          orgName: orgName,
          level: level,
          grantedAt: DateTime.now().toIso8601String().substring(0, 10),
        ),
      );
      notifyListeners();
      return null;
    }
    try {
      await api.grantOrganization(orgId, level);
      await syncAll();
      return null;
    } on ApiException catch (e) {
      return e.message;
    }
  }

  Future<String?> revokeOrganization(String orgId) async {
    if (demo) {
      for (var i = 0; i < orgGrants.length; i++) {
        final g = orgGrants[i];
        if (g.orgId == orgId && g.active) {
          orgGrants[i] = OrgGrant(
            grantId: g.grantId,
            orgId: g.orgId,
            orgName: g.orgName,
            level: g.level,
            grantedAt: g.grantedAt,
            revokedAt: DateTime.now().toIso8601String().substring(0, 10),
          );
        }
      }
      notifyListeners();
      return null;
    }
    try {
      await api.revokeOrganization(orgId);
      await syncAll();
      return null;
    } on ApiException catch (e) {
      return e.message;
    }
  }

  Future<List<PublicOrg>> searchOrganizations(String query) async {
    if (demo) {
      final list = [
        PublicOrg(id: 'demo-org-1', name: 'Cairo Medical Center', type: 'hospital'),
        PublicOrg(id: 'demo-org-2', name: 'Al Borg Laboratories', type: 'laboratory_center'),
        PublicOrg(id: 'demo-org-3', name: 'Nile Valley Clinic', type: 'clinic'),
      ];
      return list.where((o) => o.name.toLowerCase().contains(query.toLowerCase())).toList();
    }
    final raw = await api.listPublicOrganizations(query: query);
    return raw.map(PublicOrg.fromJson).toList();
  }

  Future<String?> summarizeResult(ClinicalRecord record) async {
    if (demo) {
      record.summary = '[DEMO SUMMARY] ${record.title}: ${record.measuredValue.isNotEmpty ? '${record.measuredValue} ${record.unit}' : record.details}. Review with your clinician.';
      notifyListeners();
      return null;
    }
    try {
      final res = await api.summarizeResult(patientId, record.id);
      record.summary = (res['summary_text'] ?? '').toString();
      notifyListeners();
      return null;
    } on ApiException catch (e) {
      return e.message;
    }
  }

  Future<String?> summarizeFile(MedicalFile file) async {
    if (demo) {
      file.summary = '[DEMO SUMMARY] Sample plain-language summary for ${file.filename}.';
      notifyListeners();
      return null;
    }
    try {
      final res = await api.summarizeFile(patientId, file.id);
      file.summary = (res['summary_text'] ?? '').toString();
      notifyListeners();
      return null;
    } on ApiException catch (e) {
      return e.message;
    }
  }

  Future<void> loadConversation(String conversationId) async {
    activeConversationId = conversationId;
    _persistPrefs();
    if (demo) {
      notifyListeners();
      return;
    }
    try {
      final raw = await api.getMessages(conversationId);
      chatMessages = raw
          .map((m) => ChatMsg(m['role'] == 'user', (m['content'] ?? '').toString(), createdAt: _dateOnly(m['created_at'])))
          .toList();
      notifyListeners();
    } catch (_) {}
  }

  Future<String?> startNewConversation() async {
    if (demo) {
      final id = 'demo-conv-${DateTime.now().millisecondsSinceEpoch}';
      conversations.insert(0, ChatConversation(id: id, title: 'New demo chat', createdAt: DateTime.now().toIso8601String().substring(0, 10)));
      activeConversationId = id;
      chatMessages = [ChatMsg(false, 'Started a new Demo Preview chat.')];
      notifyListeners();
      return null;
    }
    try {
      final created = await api.createConversation();
      final id = (created['id'] ?? '').toString();
      conversations.insert(0, ChatConversation(id: id, createdAt: (created['created_at'] ?? '').toString()));
      activeConversationId = id;
      chatMessages = [];
      _persistPrefs();
      notifyListeners();
      return null;
    } on ApiException catch (e) {
      return e.message;
    }
  }

  Future<String?> sendChat(String text) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return null;
    chatMessages.add(ChatMsg(true, trimmed));
    notifyListeners();

    if (demo) {
      await Future.delayed(const Duration(milliseconds: 350));
      chatMessages.add(ChatMsg(
        false,
        '[DEMO RESPONSE] In live mode, your question is sent with your de-identified backend records to the MediTech AI assistant. Sign in to use live AI.',
      ));
      notifyListeners();
      return null;
    }

    try {
      if (activeConversationId == null) {
        final err = await startNewConversation();
        if (err != null) return err;
      }
      final res = await api.sendChatMessage(activeConversationId!, trimmed);
      final reply = (res['assistant_message']?['content'] ?? '').toString();
      chatMessages.add(ChatMsg(false, reply.isEmpty ? 'No response returned.' : reply));
      notifyListeners();
      return null;
    } on ApiException catch (e) {
      chatMessages.add(ChatMsg(false, 'Error: ${e.message}'));
      notifyListeners();
      return e.message;
    } catch (e) {
      chatMessages.add(ChatMsg(false, 'Error: $e'));
      notifyListeners();
      return e.toString();
    }
  }

  void logOut() {
    final token = accessToken;
    final wasDemo = demo;
    loggedIn = false;
    demo = false;
    accessToken = '';
    patientId = '';
    activeConversationId = null;
    syncError = null;
    records = [];
    medications = [];
    files = [];
    accessRequests = [];
    orgGrants = [];
    conversations = [];
    chatMessages = [];
    profile = PatientProfile();
    _persistPrefs();
    notifyListeners();
    if (!wasDemo && token.isNotEmpty) {
      MediTechApi(baseUrl: apiBaseUrl, accessToken: token).logout().catchError((_) {});
    }
  }
}

final store = Store();
final shellTab = ValueNotifier<int>(0);
