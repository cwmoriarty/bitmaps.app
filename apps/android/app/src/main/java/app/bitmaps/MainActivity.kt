package app.bitmaps

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import app.bitmaps.navigation.NavigationController
import app.bitmaps.network.BitmapsApiClient
import app.bitmaps.ui.BitmapsScreen

class MainActivity : ComponentActivity() {
    private lateinit var navController: NavigationController
    private val apiClient = BitmapsApiClient()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        navController = NavigationController(this)
        setContent {
            BitmapsScreen(api = apiClient, navController = navController)
        }
    }

    override fun onDestroy() {
        navController.shutdown()
        super.onDestroy()
    }
}
