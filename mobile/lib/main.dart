import 'package:flutter/material.dart';
import 'screens.dart';
import 'store.dart';

void main() => runApp(const MediTechApp());

class MediTechApp extends StatefulWidget {
  const MediTechApp({super.key});
  @override
  State<MediTechApp> createState() => _MediTechAppState();
}

class _MediTechAppState extends State<MediTechApp> {
  late final Future<void> _initFuture;

  @override
  void initState() {
    super.initState();
    _initFuture = store.load();
  }

  ThemeData _theme(bool dark) {
    final scheme = ColorScheme.fromSeed(
      seedColor: royal,
      brightness: dark ? Brightness.dark : Brightness.light,
      primary: royal,
      secondary: aqua,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: dark ? const Color(0xFF0A1226) : cloud,
      cardTheme: CardThemeData(
        color: dark ? const Color(0xFF131E3A) : Colors.white,
        elevation: 2,
        shadowColor: royal.withValues(alpha: .10),
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: dark ? const Color(0xFF131E3A) : Colors.white,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none),
      ),
      navigationBarTheme: NavigationBarThemeData(
        indicatorColor: aqua.withValues(alpha: .25),
        backgroundColor: dark ? const Color(0xFF131E3A) : Colors.white,
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        elevation: 0,
        foregroundColor: dark ? Colors.white : navy,
      ),
    );
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<void>(
        future: _initFuture,
        builder: (c, s) {
          if (s.connectionState != ConnectionState.done) {
            return const MaterialApp(debugShowCheckedModeBanner: false, home: Splash());
          }
          return ListenableBuilder(
            listenable: store,
            builder: (c, _) => MaterialApp(
              debugShowCheckedModeBanner: false,
              title: 'MediTech',
              theme: _theme(false),
              darkTheme: _theme(true),
              themeMode: store.dark ? ThemeMode.dark : ThemeMode.light,
              home: !store.onboarded
                  ? const Onboarding()
                  : (store.loggedIn ? const Shell() : const AuthScreen()),
            ),
          );
        },
      );
}
