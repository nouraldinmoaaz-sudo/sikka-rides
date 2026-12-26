import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  runApp(const SikkaApp());
}

class SikkaApp extends StatelessWidget {
  const SikkaApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'سِكَّة | SIKKA',
      debugShowCheckedModeBanner: false,
      locale: const Locale('ar', 'EG'),
      supportedLocales: const [Locale('ar', 'EG')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      theme: ThemeData(
        brightness: Brightness.light,
        scaffoldBackgroundColor: const Color(0xFFF8FAFC),
        colorScheme: const ColorScheme.light(
          primary: Color(0xFF059669),
          secondary: Color(0xFFD97706),
          surface: Color(0xFFFFFFFF),
        ),
        useMaterial3: true,
      ),
      darkTheme: ThemeData(
        brightness: Brightness.dark,
        scaffoldBackgroundColor: const Color(0xFF080C15),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFF10B981),
          secondary: Color(0xFFF59E0B),
          surface: Color(0xFF121929),
        ),
        useMaterial3: true,
      ),
      themeMode: ThemeMode.light,
      home: const RootGateScreen(),
    );
  }
}

class ApiClient {
  static String baseUrl = 'http://192.168.1.15:8765';

  static Future<Map<String, dynamic>> post(String path, Map<String, dynamic> body) async {
    final res = await http.post(
      Uri.parse('$baseUrl$path'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode(body),
    );
    final decoded = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    if (res.statusCode >= 400) {
      throw Exception(decoded['error'] ?? 'حدث خطأ في الاتصال');
    }
    return decoded;
  }

  static Future<Map<String, dynamic>> get(String path) async {
    final res = await http.get(Uri.parse('$baseUrl$path'));
    final decoded = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    if (res.statusCode >= 400) {
      throw Exception(decoded['error'] ?? 'حدث خطأ');
    }
    return decoded;
  }
}

class RootGateScreen extends StatefulWidget {
  const RootGateScreen({super.key});

  @override
  State<RootGateScreen> createState() => _RootGateScreenState();
}

class _RootGateScreenState extends State<RootGateScreen> {
  Map<String, dynamic>? currentUser;
  bool loading = true;

  @override
  void initState() {
    super.initState();
    _restoreSession();
  }

  Future<void> _restoreSession() async {
    final prefs = await SharedPreferences.getInstance();
    final savedUrl = prefs.getString('sikka_api_url');
    if (savedUrl != null && savedUrl.isNotEmpty) ApiClient.baseUrl = savedUrl;

    final uid = prefs.getInt('sikka_uid');
    final tok = prefs.getString('sikka_tok') ?? '';
    if (uid != null) {
      try {
        final data = await ApiClient.get('/api/me?user_id=$uid&token=$tok');
        setState(() => currentUser = data['user'] as Map<String, dynamic>);
      } catch (_) {}
    }
    setState(() => loading = false);
  }

  void _onLoggedIn(Map<String, dynamic> user) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt('sikka_uid', user['id'] as int);
    await prefs.setString('sikka_tok', (user['token'] ?? '').toString());
    setState(() => currentUser = user);
  }

  void _onLogout() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('sikka_uid');
    await prefs.remove('sikka_tok');
    setState(() => currentUser = null);
  }

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (currentUser == null) {
      return AuthScreen(onAuthSuccess: _onLoggedIn);
    }
    return MainMobileShell(user: currentUser!, onLogout: _onLogout);
  }
}

// ================= 1. CENTERED KYC AUTH SCREEN =================
class AuthScreen extends StatefulWidget {
  final void Function(Map<String, dynamic>) onAuthSuccess;
  const AuthScreen({super.key, required this.onAuthSuccess});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool isRegister = true;
  bool busy = false;
  String? errorMsg;

  final nameCtrl = TextEditingController();
  final phoneCtrl = TextEditingController();
  final emailCtrl = TextEditingController();
  final nidCtrl = TextEditingController();
  final addressCtrl = TextEditingController();
  final jobCtrl = TextEditingController();
  final passCtrl = TextEditingController();
  final carCtrl = TextEditingController();
  final loginIdCtrl = TextEditingController();
  final loginPassCtrl = TextEditingController();

  String role = 'rider';
  String vehicleType = 'car';

  Future<void> _submit() async {
    setState(() {
      busy = true;
      errorMsg = null;
    });
    try {
      if (isRegister) {
        final data = await ApiClient.post('/api/register', {
          'full_name': nameCtrl.text.trim(),
          'phone': phoneCtrl.text.trim(),
          'email': emailCtrl.text.trim(),
          'national_id': nidCtrl.text.trim(),
          'password': passCtrl.text.trim(),
          'address': addressCtrl.text.trim(),
          'job_title': jobCtrl.text.trim(),
          'role': role,
          'vehicle_type': vehicleType,
          'car_model': carCtrl.text.trim(),
        });
        widget.onAuthSuccess(data['user'] as Map<String, dynamic>);
      } else {
        final data = await ApiClient.post('/api/login', {
          'identifier': loginIdCtrl.text.trim(),
          'password': loginPassCtrl.text.trim(),
        });
        widget.onAuthSuccess(data['user'] as Map<String, dynamic>);
      }
    } catch (e) {
      setState(() => errorMsg = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void _configureServerDialog() {
    final urlCtrl = TextEditingController(text: ApiClient.baseUrl);
    showDialog(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('عنوان سيرفر سِكَّة (API URL)'),
        content: TextField(
          controller: urlCtrl,
          decoration: const InputDecoration(hintText: 'https://....lhr.life أو http://192.168.1.15:8765'),
        ),
        actions: [
          TextButton(
            onPressed: () async {
              ApiClient.baseUrl = urlCtrl.text.trim();
              final prefs = await SharedPreferences.getInstance();
              await prefs.setString('sikka_api_url', ApiClient.baseUrl);
              if (mounted) Navigator.pop(context);
            },
            child: const Text('حفظ'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        actions: [
          IconButton(
            icon: const Icon(Icons.settings_ethernet, color: Colors.white54),
            tooltip: 'إعداد رابط السيرفر',
            onPressed: _configureServerDialog,
          ),
        ],
      ),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
          child: Column(
            children: [
              Container(
                width: 62,
                height: 62,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(18),
                  gradient: const LinearGradient(colors: [Color(0xFF10B981), Color(0xFFF59E0B)]),
                ),
                alignment: Alignment.center,
                child: const Text('س', style: TextStyle(fontSize: 30, fontWeight: FontWeight.w900, color: Color(0xFF04130D))),
              ),
              const SizedBox(height: 8),
              const Text('سِكَّة', style: TextStyle(fontSize: 30, fontWeight: FontWeight.w900)),
              const Text('مشوارك آمن، موثوق، وبسعرك', style: TextStyle(fontSize: 15, color: Color(0xFF34D399), fontWeight: FontWeight.bold)),
              const SizedBox(height: 18),
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: const Color(0xFF121929),
                  borderRadius: BorderRadius.circular(22),
                  border: Border.all(color: Colors.white12),
                ),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: isRegister ? const Color(0xFF10B981) : Colors.transparent,
                              foregroundColor: isRegister ? Colors.black : Colors.white70,
                            ),
                            onPressed: () => setState(() => isRegister = true),
                            child: const Text('إنشاء حساب جديد', style: TextStyle(fontWeight: FontWeight.bold)),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: !isRegister ? const Color(0xFF10B981) : Colors.transparent,
                              foregroundColor: !isRegister ? Colors.black : Colors.white70,
                            ),
                            onPressed: () => setState(() => isRegister = false),
                            child: const Text('تسجيل الدخول', style: TextStyle(fontWeight: FontWeight.bold)),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    if (isRegister) ...[
                      _input(nameCtrl, 'الاسم بالكامل (كما في البطاقة) *'),
                      _input(phoneCtrl, 'رقم الموبايل *', type: TextInputType.phone),
                      _input(nidCtrl, 'رقم البطاقة القومية (14 رقم) *', type: TextInputType.number),
                      _input(emailCtrl, 'البريد الإلكتروني *', type: TextInputType.emailAddress),
                      _input(addressCtrl, 'العنوان بالتفصيل *'),
                      _input(jobCtrl, 'الوظيفة / جهة العمل *'),
                      _input(passCtrl, 'كلمة المرور *', obscure: true),
                      DropdownButtonFormField<String>(
                        value: role,
                        decoration: const InputDecoration(labelText: 'نوع الحساب'),
                        items: const [
                          DropdownMenuItem(value: 'rider', child: Text('🙋‍♂️ راكب (أبحث عن توصيلة)')),
                          DropdownMenuItem(value: 'driver', child: Text('🚘 كابتن / لدي وسيلة انتقال')),
                        ],
                        onChanged: (v) => setState(() => role = v ?? 'rider'),
                      ),
                      if (role == 'driver') ...[
                        const SizedBox(height: 8),
                        DropdownButtonFormField<String>(
                          value: vehicleType,
                          decoration: const InputDecoration(labelText: 'نوع المركبة'),
                          items: const [
                            DropdownMenuItem(value: 'car', child: Text('🚘 عربية ملاكي')),
                            DropdownMenuItem(value: 'moto', child: Text('🏍️ موتوسيكل')),
                            DropdownMenuItem(value: 'scooter', child: Text('🛵 سكوتر')),
                            DropdownMenuItem(value: 'bike', child: Text('🚲 عجلة / بايك')),
                          ],
                          onChanged: (v) => setState(() => vehicleType = v ?? 'car'),
                        ),
                        _input(carCtrl, 'موديل ورقم المركبة'),
                      ],
                    ] else ...[
                      _input(loginIdCtrl, 'رقم الموبايل أو الإيميل أو الرقم القومي'),
                      _input(loginPassCtrl, 'كلمة المرور', obscure: true),
                    ],
                    if (errorMsg != null) ...[
                      const SizedBox(height: 10),
                      Text(errorMsg!, style: const TextStyle(color: Colors.redAccent, fontSize: 13)),
                    ],
                    const SizedBox(height: 14),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF10B981),
                          foregroundColor: const Color(0xFF04130D),
                        ),
                        onPressed: busy ? null : _submit,
                        child: Text(
                          busy ? 'جاري التحقق...' : (isRegister ? 'تسجيل وتوثيق الحساب' : 'تسجيل الدخول'),
                          style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _input(TextEditingController c, String label, {bool obscure = false, TextInputType? type}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 9),
      child: TextField(
        controller: c,
        obscureText: obscure,
        keyboardType: type,
        decoration: InputDecoration(
          labelText: label,
          filled: true,
          fillColor: const Color(0xFF0C1220),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
          isDense: true,
        ),
      ),
    );
  }
}

// ================= 2. NATIVE 4-TAB MOBILE SHELL =================
class MainMobileShell extends StatefulWidget {
  final Map<String, dynamic> user;
  final VoidCallback onLogout;
  const MainMobileShell({super.key, required this.user, required this.onLogout});

  @override
  State<MainMobileShell> createState() => _MainMobileShellState();
}

class _MainMobileShellState extends State<MainMobileShell> {
  int tabIndex = 0;
  String role = 'rider';
  String part = 'paid';
  String vehicle = 'car';
  int seats = 1;
  final priceCtrl = TextEditingController(text: '65');
  final noteCtrl = TextEditingController();
  final chatCtrl = TextEditingController();

  List<dynamic> rides = [];
  List<dynamic> messages = [];
  int? chatPartnerId;
  String chatPartnerName = 'الشات المباشر';
  Timer? pollTimer;

  final LatLng nasrCity = const LatLng(30.0561, 31.3394);
  final LatLng newCairo = const LatLng(30.0169, 31.4342);

  @override
  void initState() {
    super.initState();
    role = (widget.user['role'] ?? 'rider').toString();
    _fetchRides();
    pollTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      _fetchRides();
      if (chatPartnerId != null) _fetchChat();
    });
  }

  @override
  void dispose() {
    pollTimer?.cancel();
    super.dispose();
  }

  Future<void> _fetchRides() async {
    try {
      final data = await ApiClient.get('/api/rides?user_id=${widget.user['id']}');
      if (mounted) setState(() => rides = data['rides'] as List<dynamic>);
    } catch (_) {}
  }

  Future<void> _publishRide() async {
    final price = part == 'free' ? 0 : (double.tryParse(priceCtrl.text) ?? 65);
    await ApiClient.post('/api/rides', {
      'user_id': widget.user['id'],
      'listing_type': role == 'rider' ? 'rider_request' : 'driver_trip',
      'part': price == 0 ? 'free' : 'paid',
      'vehicle_type': vehicle,
      'from_name': 'مدينة نصر - عباس العقاد',
      'from_lat': nasrCity.latitude,
      'from_lng': nasrCity.longitude,
      'to_name': 'التجمع الخامس - التسعين',
      'to_lat': newCairo.latitude,
      'to_lng': newCairo.longitude,
      'distance_km': 14.2,
      'seats': vehicle == 'car' ? seats : 1,
      'proposed_price': price,
      'note': noteCtrl.text.trim(),
    });
    noteCtrl.clear();
    await _fetchRides();
    setState(() => tabIndex = 1);
  }

  Future<void> _sendOffer(int rideId, int toUid, double amount) async {
    await ApiClient.post('/api/offers', {
      'ride_id': rideId,
      'from_user_id': widget.user['id'],
      'to_user_id': toUid,
      'amount': amount,
    });
    await _fetchRides();
  }

  Future<void> _fetchChat() async {
    if (chatPartnerId == null) return;
    final data = await ApiClient.get('/api/messages?user1=${widget.user['id']}&user2=$chatPartnerId');
    if (mounted) setState(() => messages = data['messages'] as List<dynamic>);
  }

  Future<void> _sendChat() async {
    if (chatPartnerId == null || chatCtrl.text.trim().isEmpty) return;
    final txt = chatCtrl.text.trim();
    chatCtrl.clear();
    await ApiClient.post('/api/messages', {
      'sender_id': widget.user['id'],
      'receiver_id': chatPartnerId,
      'text': txt,
    });
    await _fetchChat();
  }

  @override
  Widget build(BuildContext context) {
    final uberEst = vehicle == 'car' ? 225 : 65;
    final curPrice = part == 'free' ? 0 : (double.tryParse(priceCtrl.text) ?? 65);
    final saved = (uberEst - curPrice).clamp(0, 9999);

    return Scaffold(
      appBar: AppBar(
        backgroundColor: const Color(0xFF0E1525),
        title: const Text('سِكَّة | SIKKA', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 18)),
        actions: [
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'rider', label: Text('راكب')),
              ButtonSegment(value: 'driver', label: Text('كابتن')),
            ],
            selected: {role},
            onSelectionChanged: (s) => setState(() => role = s.first),
          ),
          const SizedBox(width: 10),
        ],
      ),
      body: IndexedStack(
        index: tabIndex,
        children: [
          // TAB 0: GPS MAP + BOTTOM SHEET
          Stack(
            children: [
              FlutterMap(
                options: MapOptions(initialCenter: const LatLng(30.038, 31.38), initialZoom: 12),
                children: [
                  TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'),
                  PolylineLayer(
                    polylines: [
                      Polyline(points: [nasrCity, newCairo], strokeWidth: 5, color: const Color(0xFFF59E0B)),
                    ],
                  ),
                ],
              ),
              Align(
                alignment: Alignment.bottomCenter,
                child: Container(
                  padding: const EdgeInsets.all(14),
                  decoration: const BoxDecoration(
                    color: Color(0xFF121929),
                    borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: ChoiceChip(
                              label: const Text('💚 ببلاش (0 ج.م)'),
                              selected: part == 'free',
                              onSelected: (_) => setState(() => part = 'free'),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: ChoiceChip(
                              label: const Text('💰 بفلوس (في طريقي)'),
                              selected: part == 'paid',
                              onSelected: (_) => setState(() => part = 'paid'),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 6,
                        children: [
                          for (final v in [('car', '🚘 عربية'), ('moto', '🏍️ موتوسيكل'), ('scooter', '🛵 سكوتر'), ('bike', '🚲 عجلة')])
                            ChoiceChip(
                              label: Text(v.$2),
                              selected: vehicle == v.$1,
                              onSelected: (_) => setState(() => vehicle = v.$1),
                            ),
                        ],
                      ),
                      if (part == 'paid')
                        Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: TextField(
                            controller: priceCtrl,
                            keyboardType: TextInputType.number,
                            onChanged: (_) => setState(() {}),
                            decoration: const InputDecoration(labelText: 'حط سعرك بحرية (ج.م)', isDense: true),
                          ),
                        ),
                      Container(
                        width: double.infinity,
                        margin: const EdgeInsets.symmetric(vertical: 8),
                        padding: const EdgeInsets.all(9),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0E2923),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          '🔥 سعر أوبر: $uberEst ج.م — وفّرت $saved ج.م لأن المشوار مشاركة طريق!',
                          style: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.bold, fontSize: 12.5),
                        ),
                      ),
                      SizedBox(
                        width: double.infinity,
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFFF59E0B),
                            foregroundColor: Colors.black,
                          ),
                          onPressed: _publishRide,
                          child: const Text('🚀 انشر مشوارك الآن', style: TextStyle(fontWeight: FontWeight.w900)),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),

          // TAB 1: OFFERS LIST
          ListView.builder(
            padding: const EdgeInsets.all(14),
            itemCount: rides.length,
            itemBuilder: (_, i) {
              final r = rides[i] as Map<String, dynamic>;
              final price = r['proposed_price'];
              final ue = r['uber_estimate'] ?? 200;
              return Card(
                color: const Color(0xFF192338),
                margin: const EdgeInsets.only(bottom: 10),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text('${r['full_name']} (${r['vehicle_type']})', style: const TextStyle(fontWeight: FontWeight.bold)),
                          Text('$price ج.م (بدل أوبر $ue)', style: const TextStyle(color: Color(0xFFFBBF24), fontWeight: FontWeight.w900)),
                        ],
                      ),
                      Text('🛡️ بطاقة موثقة: ${r['masked_national_id']} • 💼 ${r['job_title']}',
                          style: const TextStyle(fontSize: 12, color: Color(0xFF34D399))),
                      const SizedBox(height: 6),
                      Text('📍 ${r['from_name']} ⬅️ ${r['to_name']}', style: const TextStyle(fontSize: 12.5)),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          ElevatedButton(
                            onPressed: () => _sendOffer(r['id'] as int, r['user_id'] as int, (price as num).toDouble()),
                            child: const Text('✅ موافق'),
                          ),
                          const SizedBox(width: 8),
                          OutlinedButton(
                            onPressed: () {
                              setState(() {
                                chatPartnerId = r['user_id'] as int;
                                chatPartnerName = r['full_name'].toString();
                                tabIndex = 2;
                              });
                              _fetchChat();
                            },
                            child: const Text('💬 شات'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              );
            },
          ),

          // TAB 2: IN-APP CHAT
          Column(
            children: [
              ListTile(
                tileColor: const Color(0xFF121929),
                title: Text(chatPartnerName, style: const TextStyle(fontWeight: FontWeight.bold)),
                subtitle: const Text('🛡️ محادثة موثقة ومحمية', style: TextStyle(color: Color(0xFF34D399), fontSize: 12)),
              ),
              Expanded(
                child: ListView.builder(
                  padding: const EdgeInsets.all(14),
                  itemCount: messages.length,
                  itemBuilder: (_, i) {
                    final m = messages[i] as Map<String, dynamic>;
                    final mine = m['sender_id'] == widget.user['id'];
                    return Align(
                      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        decoration: BoxDecoration(
                          color: mine ? const Color(0xFF059669) : const Color(0xFF192338),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Text(m['text'].toString()),
                      ),
                    );
                  },
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(10),
                child: Row(
                  children: [
                    Expanded(child: TextField(controller: chatCtrl, decoration: const InputDecoration(hintText: 'اكتب رسالتك...'))),
                    IconButton(icon: const Icon(Icons.send, color: Color(0xFF10B981)), onPressed: _sendChat),
                  ],
                ),
              ),
            ],
          ),

          // TAB 3: VERIFIED DIGITAL ID PROFILE
          Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: const Color(0xFF13253A),
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: const Color(0xFF34D399)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('🛡️ بطاقة عضوية سِكَّة الموثقة', style: TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.bold)),
                      const SizedBox(height: 6),
                      Text(widget.user['full_name'].toString(), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
                      Text('💼 ${widget.user['job_title']} • ${widget.user['address']}', style: const TextStyle(color: Colors.white70)),
                      const SizedBox(height: 8),
                      Text('الرقم القومي: ${widget.user['masked_national_id']}'),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                ListTile(
                  tileColor: const Color(0xFF192338),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  leading: const Icon(Icons.logout, color: Colors.redAccent),
                  title: const Text('تسجيل الخروج'),
                  onTap: widget.onLogout,
                ),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tabIndex,
        onDestinationSelected: (idx) => setState(() => tabIndex = idx),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.map), label: 'مشواري'),
          NavigationDestination(icon: Icon(Icons.directions_car), label: 'العروض'),
          NavigationDestination(icon: Icon(Icons.chat_bubble_outline), label: 'الشات'),
          NavigationDestination(icon: Icon(Icons.verified_user), label: 'حسابي'),
        ],
      ),
    );
  }
}
